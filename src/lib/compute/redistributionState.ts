import type {
  InTransitTransfer,
  Medicine,
  ScenarioDataset,
  StockoutResult,
  TransportRoute,
} from '@shared/contracts/domain';
import type { FacilityMedicineExpirySummary } from '@shared/contracts/expiry';
import type { SupplyPolicyConfig } from '@shared/contracts/policy';
import type {
  TransferCapReason,
  TransferProposal,
} from '@shared/contracts/redistribution';
import { addDaysToIsoDate, daysBetweenIsoDates, roundTo } from './assertions';
import {
  computeProtectedReserveUnits,
  type EligibleBatchCandidate,
  type MutableDonorState,
} from './redistributionConstraints';

export function buildProposalId(
  scenarioId: string,
  version: number,
  sourceFacilityId: string,
  targetFacilityId: string,
  medicineId: string,
  batchId: string,
): string {
  return `XFER-${scenarioId}-v${version}-${sourceFacilityId}-${targetFacilityId}-${medicineId}-${batchId}`;
}

export function determineCapReason(
  transferUnits: number,
  remainingGap: number,
  donorSurplus: number,
  batchQty: number,
  routeCap: number,
): TransferCapReason {
  if (transferUnits === routeCap && routeCap < remainingGap && routeCap <= donorSurplus && routeCap <= batchQty) {
    return 'route_capacity';
  }
  if (transferUnits === batchQty && batchQty < remainingGap && batchQty <= donorSurplus) {
    return 'batch_quantity';
  }
  if (transferUnits === donorSurplus && donorSurplus < remainingGap) {
    return 'donor_surplus';
  }
  return 'recipient_gap';
}

export function buildDonorStates(
  scenario: ScenarioDataset,
  stockouts: readonly StockoutResult[],
  expirySummaries: readonly FacilityMedicineExpirySummary[],
  policy: SupplyPolicyConfig,
  existingProposals: readonly TransferProposal[],
): Map<string, MutableDonorState> {
  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const stockoutMap = new Map(stockouts.map((s) => [`${s.facilityId}:${s.medicineId}`, s]));
  const expiryMap = new Map(expirySummaries.map((e) => [`${e.facilityId}:${e.medicineId}`, e]));
  const donorMap = new Map<string, MutableDonorState>();

  for (const record of scenario.inventory) {
    const key = `${record.facilityId}:${record.medicineId}`;
    const med = medMap.get(record.medicineId);
    const stockout = stockoutMap.get(key);
    if (!med || !stockout) {
      throw new RangeError(`Missing medicine or stockout prediction for '${key}'.`);
    }
    const expirySummary = expiryMap.get(key);
    const atRiskByBatch = new Map((expirySummary?.batches ?? []).map((b) => [b.batchId, b.atRiskWastageUnits]));

    const batches = [...record.batches]
      .map((batch) => ({
        batch,
        daysUntilExpiry: batch.expiryDate === null ? null : daysBetweenIsoDates(scenario.referenceDate, batch.expiryDate),
        remainingUnits: batch.quantityUnits,
        atRiskRemainingUnits: atRiskByBatch.get(batch.id) ?? 0,
      }))
      .sort(
        (a, b) =>
          (a.daysUntilExpiry ?? Number.POSITIVE_INFINITY) - (b.daysUntilExpiry ?? Number.POSITIVE_INFINITY) ||
          a.batch.id.localeCompare(b.batch.id),
      );

    donorMap.set(key, {
      facilityId: record.facilityId,
      medicineId: record.medicineId,
      usableStockUnits: stockout.usableStockUnits,
      forecastDailyDemand: stockout.forecastDailyDemand,
      protectedReserveUnits: computeProtectedReserveUnits(stockout, med.leadTimeDays, policy),
      batches,
      allocatedOutboundUnits: 0,
    });
  }

  const inTransitIds = new Set((scenario.inTransitTransfers ?? []).map((t) => t.id));
  for (const existing of existingProposals) {
    if (existing.status !== 'proposed' && existing.status !== 'approved' && existing.status !== 'dispatched') {
      continue;
    }
    if (existing.status === 'dispatched' && inTransitIds.has(existing.id)) {
      continue;
    }
    const donor = donorMap.get(`${existing.sourceFacilityId}:${existing.medicineId}`);
    if (!donor) continue;
    donor.allocatedOutboundUnits += existing.transferUnits;
    const batchState = donor.batches.find((b) => b.batch.id === existing.batchId);
    if (batchState) {
      batchState.remainingUnits = Math.max(0, batchState.remainingUnits - existing.transferUnits);
      batchState.atRiskRemainingUnits = Math.max(0, batchState.atRiskRemainingUnits - existing.transferUnits);
    }
  }

  return donorMap;
}

export function buildRouteState(
  routes: readonly TransportRoute[],
  existingProposals: readonly TransferProposal[],
  inTransitTransfers: readonly InTransitTransfer[] = [],
): { readonly routeMap: Map<string, TransportRoute>; readonly routeCapacityRemaining: Map<string, number> } {
  const routeMap = new Map<string, TransportRoute>();
  const routeCapacityRemaining = new Map<string, number>();
  for (const route of routes) {
    const key = `${route.fromFacilityId}->${route.toFacilityId}`;
    routeMap.set(key, route);
    routeCapacityRemaining.set(key, route.maxCapacityUnits);
  }
  const seenIds = new Set<string>();
  for (const xfer of inTransitTransfers) {
    seenIds.add(xfer.id);
    const key = `${xfer.sourceFacilityId}->${xfer.targetFacilityId}`;
    const cur = routeCapacityRemaining.get(key);
    if (cur !== undefined) {
      routeCapacityRemaining.set(key, Math.max(0, cur - xfer.transferUnits));
    }
  }
  for (const existing of existingProposals) {
    if (seenIds.has(existing.id)) continue;
    if (existing.status !== 'proposed' && existing.status !== 'approved' && existing.status !== 'dispatched') {
      continue;
    }
    const key = `${existing.sourceFacilityId}->${existing.targetFacilityId}`;
    const cur = routeCapacityRemaining.get(key);
    if (cur !== undefined) {
      routeCapacityRemaining.set(key, Math.max(0, cur - existing.transferUnits));
    }
  }
  return { routeMap, routeCapacityRemaining };
}

export function buildProposalRecord(
  scenario: ScenarioDataset,
  opt: EligibleBatchCandidate,
  medicine: Medicine,
  transferUnits: number,
  wastagePreventedUnits: number,
  cappedBy: TransferCapReason,
  recipientStockBefore: number,
  recipientDemand: number,
  routeCapBefore: number,
  donorStockBefore: number,
  policy: SupplyPolicyConfig,
): TransferProposal {
  const donorDemand = opt.donor.forecastDailyDemand;
  const donorStockAfter = donorStockBefore - transferUnits;
  const recipientStockAfter = recipientStockBefore + transferUnits;
  const donorDaysBefore = donorDemand !== null && donorDemand > 0 ? roundTo(donorStockBefore / donorDemand, 1) : null;
  const donorDaysAfter = donorDemand !== null && donorDemand > 0 ? roundTo(donorStockAfter / donorDemand, 1) : null;
  const recipientDaysBefore = roundTo(recipientStockBefore / recipientDemand, 1);
  const recipientDaysAfter = roundTo(recipientStockAfter / recipientDemand, 1);

  const batchExpiry = opt.batchState.batch.expiryDate;
  const daysUntilExpiry = opt.batchState.daysUntilExpiry;
  if (batchExpiry === null || daysUntilExpiry === null) {
    throw new RangeError(`Cannot build transfer proposal for batch '${opt.batchState.batch.id}' without known expiry date.`);
  }

  return {
    id: buildProposalId(
      scenario.id,
      scenario.version,
      opt.donor.facilityId,
      opt.route.toFacilityId,
      medicine.id,
      opt.batchState.batch.id,
    ),
    scenarioId: scenario.id,
    scenarioVersion: scenario.version,
    sourceFacilityId: opt.donor.facilityId,
    targetFacilityId: opt.route.toFacilityId,
    medicineId: medicine.id,
    batchId: opt.batchState.batch.id,
    batchExpiryDate: batchExpiry,
    batchDaysUntilExpiry: daysUntilExpiry,
    transferUnits,
    unit: medicine.unit,
    status: 'proposed',
    donorStockBeforeUnits: donorStockBefore,
    donorStockAfterUnits: donorStockAfter,
    donorProtectedReserveUnits: opt.donor.protectedReserveUnits ?? 0,
    donorDaysOfCoverBefore: donorDaysBefore,
    donorDaysOfCoverAfter: donorDaysAfter,
    recipientStockBeforeUnits: recipientStockBefore,
    recipientStockAfterUnits: recipientStockAfter,
    recipientDaysOfCoverBefore: recipientDaysBefore,
    recipientDaysOfCoverAfter: recipientDaysAfter,
    transitHours: opt.route.transitHours,
    handlingBufferHours: policy.handlingBufferHours,
    effectiveDeliveryDays: opt.effectiveDeliveryDays,
    expectedReadyDate: addDaysToIsoDate(scenario.referenceDate, Math.ceil(opt.effectiveDeliveryDays)),
    arrivalMarginBeforeStockoutDays: opt.arrivalMarginDays,
    expiryRemainingDaysAfterHandling: opt.expiryRemainingDaysAfterHandling,
    routeMaxCapacityUnits: opt.route.maxCapacityUnits,
    routeRemainingCapacityBefore: routeCapBefore,
    routeRemainingCapacityAfter: routeCapBefore - transferUnits,
    coldChainRequired: medicine.storageRequirement === 'refrigerated',
    coldChainCompatible: medicine.storageRequirement === 'ambient' || opt.route.supportsColdChain,
    transferCost: opt.route.transferCost,
    currency: scenario.currency,
    wastagePreventedUnits,
    cappedBy,
    feasibilityScore: opt.scoreBreakdown.totalScore,
    scoreBreakdown: opt.scoreBreakdown,
    eligibilityReasonCodes: [
      'EXACT_MEDICINE_MATCH',
      'DONOR_RESERVE_PRESERVED',
      'COLD_CHAIN_AND_STORAGE_VERIFIED',
      'ARRIVAL_BEFORE_STOCKOUT',
      'SHELF_LIFE_VERIFIED',
    ],
  };
}
