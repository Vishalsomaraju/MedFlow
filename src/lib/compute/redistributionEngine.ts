import type {
  Facility,
  Medicine,
  ScenarioDataset,
  StockoutResult,
  TransportRoute,
} from '@shared/contracts/domain';
import type { FacilityMedicineExpirySummary } from '@shared/contracts/expiry';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import type {
  CandidateRejection,
  RecipientRedistributionDiagnostic,
  RedistributionPlanResult,
  TransferCapReason,
  TransferProposal,
} from '@shared/contracts/redistribution';
import { addDaysToIsoDate, daysBetweenIsoDates, roundTo } from './assertions';
import {
  computeDonorAvailableSurplus,
  computeProtectedReserveUnits,
  type EligibleBatchCandidate,
  evaluateDonorCandidate,
  type MutableDonorState,
} from './redistributionConstraints';

const RISK_PRIORITY: Record<'Critical' | 'Warning', number> = {
  Critical: 0,
  Warning: 1,
};

function determineCapReason(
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

function buildDonorStates(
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
        daysUntilExpiry: daysBetweenIsoDates(scenario.referenceDate, batch.expiryDate),
        remainingUnits: batch.quantityUnits,
        atRiskRemainingUnits: atRiskByBatch.get(batch.id) ?? 0,
      }))
      .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry || a.batch.id.localeCompare(b.batch.id));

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

  for (const existing of existingProposals) {
    if (existing.status !== 'proposed' && existing.status !== 'approved' && existing.status !== 'dispatched') {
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

function buildRouteState(
  routes: readonly TransportRoute[],
  existingProposals: readonly TransferProposal[],
): { readonly routeMap: Map<string, TransportRoute>; readonly routeCapacityRemaining: Map<string, number> } {
  const routeMap = new Map<string, TransportRoute>();
  const routeCapacityRemaining = new Map<string, number>();
  for (const route of routes) {
    const key = `${route.fromFacilityId}->${route.toFacilityId}`;
    routeMap.set(key, route);
    routeCapacityRemaining.set(key, route.maxCapacityUnits);
  }
  for (const existing of existingProposals) {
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

function buildProposalId(
  scenarioId: string,
  version: number,
  sourceFacilityId: string,
  targetFacilityId: string,
  medicineId: string,
  batchId: string,
): string {
  return `XFER-${scenarioId}-v${version}-${sourceFacilityId}-${targetFacilityId}-${medicineId}-${batchId}`;
}

function buildProposalRecord(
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
    batchExpiryDate: opt.batchState.batch.expiryDate,
    batchDaysUntilExpiry: opt.batchState.daysUntilExpiry,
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

function allocateForRecipient(
  scenario: ScenarioDataset,
  recipient: Extract<StockoutResult, { state: 'forecasted' }>,
  targetFacility: Facility,
  targetMedicine: Medicine,
  donorMap: ReadonlyMap<string, MutableDonorState>,
  routeMap: ReadonlyMap<string, TransportRoute>,
  routeCapacityRemaining: Map<string, number>,
  existingActiveProposals: readonly TransferProposal[],
  policy: SupplyPolicyConfig,
): {
  readonly proposals: readonly TransferProposal[];
  readonly rejections: readonly CandidateRejection[];
  readonly diagnostic: RecipientRedistributionDiagnostic | null;
} {
  const committedTransferInbound = existingActiveProposals
    .filter(
      (p) =>
        (p.status === 'approved' || p.status === 'dispatched') &&
        p.targetFacilityId === recipient.facilityId &&
        p.medicineId === recipient.medicineId,
    )
    .reduce((sum, p) => sum + p.transferUnits, 0);

  const targetStockUnits = Math.ceil(
    recipient.forecastDailyDemand * (targetMedicine.leadTimeDays + policy.redistributionTargetBufferDays),
  );
  const startingEffectiveStock = recipient.usableStockUnits + recipient.countedInboundUnits + committedTransferInbound;
  const recipientGapUnits = Math.max(0, targetStockUnits - startingEffectiveStock);
  if (recipientGapUnits < policy.minTransferUnits) {
    return { proposals: [], rejections: [], diagnostic: null };
  }

  const candidateDonors = [...donorMap.values()]
    .filter((d) => d.medicineId === targetMedicine.id && d.facilityId !== targetFacility.id)
    .sort((a, b) => a.facilityId.localeCompare(b.facilityId));

  const eligibleOptions: EligibleBatchCandidate[] = [];
  const recipientRejections: CandidateRejection[] = [];

  for (const donor of candidateDonors) {
    const evalResult = evaluateDonorCandidate({
      donor,
      donorMedicine: targetMedicine,
      targetFacility,
      targetMedicine,
      recipientDaysOfCover: recipient.effectiveDaysOfCover,
      recipientGapUnits,
      routeMap,
      routeCapacityRemaining,
      policy,
    });
    eligibleOptions.push(...evalResult.eligibleOptions);
    recipientRejections.push(...evalResult.rejections);
  }

  eligibleOptions.sort(
    (a, b) =>
      b.scoreBreakdown.totalScore - a.scoreBreakdown.totalScore ||
      a.batchState.daysUntilExpiry - b.batchState.daysUntilExpiry ||
      a.route.transitHours - b.route.transitHours ||
      a.donor.facilityId.localeCompare(b.donor.facilityId) ||
      a.batchState.batch.id.localeCompare(b.batchState.batch.id),
  );

  const rejectedProposalIds = new Set(
    existingActiveProposals
      .filter((p) => p.scenarioVersion === scenario.version && p.status === 'rejected')
      .map((p) => p.id),
  );
  const proposals: TransferProposal[] = [];
  let remainingGap = recipientGapUnits;
  let runningRecipientStock = startingEffectiveStock;

  for (const opt of eligibleOptions) {
    if (remainingGap < policy.minTransferUnits) break;
    const candidateId = buildProposalId(
      scenario.id,
      scenario.version,
      opt.donor.facilityId,
      opt.route.toFacilityId,
      targetMedicine.id,
      opt.batchState.batch.id,
    );
    if (rejectedProposalIds.has(candidateId)) continue;
    const donorSurplus = computeDonorAvailableSurplus(opt.donor);
    const routeCap = routeCapacityRemaining.get(opt.routeKey) ?? 0;
    const batchQty = opt.batchState.remainingUnits;
    if (donorSurplus < policy.minTransferUnits || batchQty < policy.minTransferUnits || routeCap < policy.minTransferUnits) {
      continue;
    }

    const transferUnits = Math.min(remainingGap, donorSurplus, batchQty, routeCap);
    if (transferUnits < policy.minTransferUnits) continue;

    const donorStockBefore = opt.donor.usableStockUnits - opt.donor.allocatedOutboundUnits;
    const cappedBy = determineCapReason(transferUnits, remainingGap, donorSurplus, batchQty, routeCap);
    const wastagePreventedUnits = Math.min(transferUnits, opt.batchState.atRiskRemainingUnits);

    proposals.push(
      buildProposalRecord(
        scenario,
        opt,
        targetMedicine,
        transferUnits,
        wastagePreventedUnits,
        cappedBy,
        runningRecipientStock,
        recipient.forecastDailyDemand,
        routeCap,
        donorStockBefore,
        policy,
      ),
    );

    remainingGap -= transferUnits;
    runningRecipientStock += transferUnits;
    opt.donor.allocatedOutboundUnits += transferUnits;
    opt.batchState.remainingUnits -= transferUnits;
    opt.batchState.atRiskRemainingUnits -= wastagePreventedUnits;
    routeCapacityRemaining.set(opt.routeKey, routeCap - transferUnits);
  }

  return {
    proposals,
    rejections: recipientRejections,
    diagnostic: {
      targetFacilityId: recipient.facilityId,
      medicineId: recipient.medicineId,
      recipientGapUnits,
      allocatedUnits: recipientGapUnits - remainingGap,
      unmetGapUnits: remainingGap,
      proposalIds: proposals.map((p) => p.id),
      rejections: recipientRejections,
    },
  };
}

export function generateRedistributionPlan(
  scenario: ScenarioDataset,
  stockouts: readonly StockoutResult[],
  expirySummaries: readonly FacilityMedicineExpirySummary[],
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
  existingActiveProposals: readonly TransferProposal[] = [],
): RedistributionPlanResult {
  const facilityMap = new Map<string, Facility>(scenario.facilities.map((f) => [f.id, f]));
  const medicineMap = new Map<string, Medicine>(scenario.medicines.map((m) => [m.id, m]));
  const donorMap = buildDonorStates(scenario, stockouts, expirySummaries, policy, existingActiveProposals);
  const { routeMap, routeCapacityRemaining } = buildRouteState(scenario.routes, existingActiveProposals);

  const atRiskRecipients = stockouts
    .filter((s): s is Extract<StockoutResult, { state: 'forecasted' }> => s.state === 'forecasted' && s.isAtRisk)
    .sort((a, b) => {
      const aTier = a.riskLevel === 'Critical' ? RISK_PRIORITY.Critical : RISK_PRIORITY.Warning;
      const bTier = b.riskLevel === 'Critical' ? RISK_PRIORITY.Critical : RISK_PRIORITY.Warning;
      if (aTier !== bTier) return aTier - bTier;
      if (a.effectiveDaysOfCover !== b.effectiveDaysOfCover) return a.effectiveDaysOfCover - b.effectiveDaysOfCover;
      return a.facilityId.localeCompare(b.facilityId) || a.medicineId.localeCompare(b.medicineId);
    });

  const proposals: TransferProposal[] = [];
  const allRejections: CandidateRejection[] = [];
  const recipientDiagnostics: RecipientRedistributionDiagnostic[] = [];

  for (const recipient of atRiskRecipients) {
    const targetFacility = facilityMap.get(recipient.facilityId);
    const targetMedicine = medicineMap.get(recipient.medicineId);
    if (!targetFacility || !targetMedicine) {
      throw new RangeError(`Missing facility or medicine for recipient '${recipient.facilityId}:${recipient.medicineId}'.`);
    }
    const res = allocateForRecipient(
      scenario,
      recipient,
      targetFacility,
      targetMedicine,
      donorMap,
      routeMap,
      routeCapacityRemaining,
      existingActiveProposals,
      policy,
    );
    proposals.push(...res.proposals);
    allRejections.push(...res.rejections);
    if (res.diagnostic) recipientDiagnostics.push(res.diagnostic);
  }

  return { proposals, rejections: allRejections, recipientDiagnostics };
}
