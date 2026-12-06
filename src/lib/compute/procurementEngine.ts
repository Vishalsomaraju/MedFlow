import type {
  FacilityMedicineInventory,
  Medicine,
  RiskLevel,
  ScenarioDataset,
  StockoutResult,
} from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import type {
  InventoryPositionBreakdown,
  ProcurementAssumptions,
  ProcurementPlanResult,
  ProcurementReasonCode,
  ProcurementRecommendation,
} from '@shared/contracts/procurement';
import type { TransferProposal } from '@shared/contracts/redistribution';
import {
  assertNonNegativeFinite,
  assertPositiveFinite,
  daysBetweenIsoDates,
  roundTo,
} from './assertions';

export function computeReorderPointUnits(
  forecastDailyDemand: number,
  leadTimeDays: number,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): number {
  assertNonNegativeFinite(forecastDailyDemand, 'forecastDailyDemand');
  assertPositiveFinite(leadTimeDays, 'leadTimeDays');
  return Math.ceil(forecastDailyDemand * (leadTimeDays + policy.procurementSafetyStockDays));
}

export function computeTargetStockUnits(
  forecastDailyDemand: number,
  leadTimeDays: number,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): number {
  assertNonNegativeFinite(forecastDailyDemand, 'forecastDailyDemand');
  assertPositiveFinite(leadTimeDays, 'leadTimeDays');
  return Math.ceil(forecastDailyDemand * (leadTimeDays + policy.procurementTargetCoverageDays));
}

export function computeInventoryPosition(
  record: FacilityMedicineInventory,
  stockout: StockoutResult,
  medicine: Medicine,
  proposals: readonly TransferProposal[],
  referenceDate: string,
): InventoryPositionBreakdown {
  const needHorizonDays =
    stockout.state === 'forecasted'
      ? Math.max(stockout.unassistedDaysOfCover, medicine.leadTimeDays)
      : medicine.leadTimeDays;

  let committedReceiptsBeforeNeedUnits = 0;
  for (const receipt of record.incomingReceipts) {
    if (receipt.status !== 'committed' || receipt.medicineId !== record.medicineId) continue;
    const arrivalDays = daysBetweenIsoDates(referenceDate, receipt.expectedArrivalDate);
    if (arrivalDays >= 0 && arrivalDays <= needHorizonDays) {
      committedReceiptsBeforeNeedUnits += receipt.quantityUnits;
    }
  }

  let approvedOrDispatchedInboundUnits = 0;
  let pendingProposalsExcludedUnits = 0;
  let allocatedOutboundUnits = 0;

  for (const proposal of proposals) {
    if (proposal.medicineId !== record.medicineId) continue;
    if (proposal.targetFacilityId === record.facilityId) {
      if (proposal.status === 'approved' || proposal.status === 'dispatched') {
        if (proposal.effectiveDeliveryDays <= needHorizonDays) {
          approvedOrDispatchedInboundUnits += proposal.transferUnits;
        }
      } else if (proposal.status === 'proposed') {
        pendingProposalsExcludedUnits += proposal.transferUnits;
      }
    }
    if (proposal.sourceFacilityId === record.facilityId) {
      if (proposal.status === 'proposed' || proposal.status === 'approved' || proposal.status === 'dispatched') {
        allocatedOutboundUnits += proposal.transferUnits;
      }
    }
  }

  const inventoryPositionUnits = Math.max(
    0,
    stockout.usableStockUnits +
      committedReceiptsBeforeNeedUnits +
      approvedOrDispatchedInboundUnits -
      allocatedOutboundUnits,
  );

  return {
    usableOnHandUnits: stockout.usableStockUnits,
    committedReceiptsBeforeNeedUnits,
    approvedOrDispatchedInboundUnits,
    pendingProposalsExcludedUnits,
    allocatedOutboundUnits,
    expiredStockExcludedUnits: stockout.expiredStockUnits,
    inventoryPositionUnits,
  };
}

function buildAssumptions(
  scenario: ScenarioDataset,
  medicine: Medicine,
  policy: SupplyPolicyConfig,
): ProcurementAssumptions {
  return {
    referenceDate: scenario.referenceDate,
    currency: scenario.currency,
    replenishmentMethod: 'target_stock_horizon',
    leadTimeDays: medicine.leadTimeDays,
    safetyStockDays: policy.procurementSafetyStockDays,
    targetCoverageDays: policy.procurementTargetCoverageDays,
    pendingProposalsCountedAsSupply: false,
  };
}

function appendSupplyPositionReasons(
  pos: InventoryPositionBreakdown,
  reasons: ProcurementReasonCode[],
): void {
  if (pos.committedReceiptsBeforeNeedUnits > 0) reasons.push('COMMITTED_RECEIPT_COUNTED');
  if (pos.approvedOrDispatchedInboundUnits > 0) reasons.push('APPROVED_TRANSFER_COUNTED');
  if (pos.pendingProposalsExcludedUnits > 0) reasons.push('PENDING_PROPOSALS_EXCLUDED');
  if (pos.allocatedOutboundUnits > 0) reasons.push('OUTBOUND_ALLOCATION_SUBTRACTED');
}

export function evaluateFacilityMedicineProcurement(
  scenario: ScenarioDataset,
  record: FacilityMedicineInventory,
  stockout: StockoutResult,
  medicine: Medicine,
  proposals: readonly TransferProposal[],
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): ProcurementRecommendation {
  const inventoryPosition = computeInventoryPosition(
    record,
    stockout,
    medicine,
    proposals,
    scenario.referenceDate,
  );
  const assumptions = buildAssumptions(scenario, medicine, policy);
  const reasons: ProcurementReasonCode[] = [];
  appendSupplyPositionReasons(inventoryPosition, reasons);

  if (stockout.state === 'unknown_demand') {
    reasons.push('EMPTY_CONSUMPTION_HISTORY');
    return {
      facilityId: record.facilityId,
      medicineId: medicine.id,
      state: 'unknown_demand',
      forecastDailyDemand: null,
      inventoryPosition,
      reorderPointUnits: null,
      targetStockUnits: null,
      recommendedOrderUnits: 0,
      unit: medicine.unit,
      leadTimeDays: medicine.leadTimeDays,
      orderByDays: null,
      estimatedOrderCost: 0,
      currency: scenario.currency,
      needsReorder: false,
      urgency: 'Unknown',
      reasonCodes: reasons,
      assumptions,
    };
  }

  if (stockout.state === 'no_demand') {
    reasons.push('ZERO_FORECAST_DEMAND');
    return {
      facilityId: record.facilityId,
      medicineId: medicine.id,
      state: 'no_demand',
      forecastDailyDemand: 0,
      inventoryPosition,
      reorderPointUnits: 0,
      targetStockUnits: 0,
      recommendedOrderUnits: 0,
      unit: medicine.unit,
      leadTimeDays: medicine.leadTimeDays,
      orderByDays: null,
      estimatedOrderCost: 0,
      currency: scenario.currency,
      needsReorder: false,
      urgency: 'Healthy',
      reasonCodes: reasons,
      assumptions,
    };
  }

  const demand = stockout.forecastDailyDemand;
  const reorderPointUnits = computeReorderPointUnits(demand, medicine.leadTimeDays, policy);
  const targetStockUnits = computeTargetStockUnits(demand, medicine.leadTimeDays, policy);
  const needsReorder = inventoryPosition.inventoryPositionUnits <= reorderPointUnits;
  const recommendedOrderUnits = needsReorder
    ? Math.max(0, targetStockUnits - inventoryPosition.inventoryPositionUnits)
    : 0;

  const inventoryDays = inventoryPosition.inventoryPositionUnits / demand;
  const orderByDays = Math.max(0, Math.floor(inventoryDays - medicine.leadTimeDays));
  const immediateThreshold = Math.ceil(demand * medicine.leadTimeDays);
  const urgency: RiskLevel = !needsReorder
    ? 'Healthy'
    : inventoryPosition.inventoryPositionUnits <= immediateThreshold
      ? 'Critical'
      : 'Warning';

  reasons.push(needsReorder ? 'AT_OR_BELOW_ROP' : 'ABOVE_ROP');
  if (needsReorder && orderByDays === 0) reasons.push('IMMEDIATE_ORDER_REQUIRED');

  return {
    facilityId: record.facilityId,
    medicineId: medicine.id,
    state: 'evaluated',
    forecastDailyDemand: demand,
    inventoryPosition,
    reorderPointUnits,
    targetStockUnits,
    recommendedOrderUnits,
    unit: medicine.unit,
    leadTimeDays: medicine.leadTimeDays,
    orderByDays,
    estimatedOrderCost: roundTo(recommendedOrderUnits * medicine.unitCost, 2),
    currency: scenario.currency,
    needsReorder,
    urgency,
    reasonCodes: reasons,
    assumptions,
  };
}

const URGENCY_RANK: Record<RiskLevel, number> = {
  Critical: 0,
  Warning: 1,
  Watch: 2,
  Healthy: 3,
  Unknown: 4,
};

export function buildProcurementPlan(
  scenario: ScenarioDataset,
  stockouts: readonly StockoutResult[],
  proposals: readonly TransferProposal[] = [],
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): ProcurementPlanResult {
  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const stockoutMap = new Map(stockouts.map((s) => [`${s.facilityId}:${s.medicineId}`, s]));
  const recommendations: ProcurementRecommendation[] = [];

  for (const record of scenario.inventory) {
    const key = `${record.facilityId}:${record.medicineId}`;
    const med = medMap.get(record.medicineId);
    const stockout = stockoutMap.get(key);
    if (!med || !stockout) {
      throw new RangeError(`Missing medicine or stockout prediction for '${key}'.`);
    }
    recommendations.push(
      evaluateFacilityMedicineProcurement(scenario, record, stockout, med, proposals, policy),
    );
  }

  recommendations.sort((a, b) => {
    const rankDiff = URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency];
    if (rankDiff !== 0) return rankDiff;
    const aDays = a.orderByDays ?? Number.POSITIVE_INFINITY;
    const bDays = b.orderByDays ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;
    return a.facilityId.localeCompare(b.facilityId) || a.medicineId.localeCompare(b.medicineId);
  });

  const actionRequired = recommendations.filter((r) => r.needsReorder && r.recommendedOrderUnits > 0);
  const totalEstimatedOrderCost = roundTo(
    actionRequired.reduce((sum, r) => sum + r.estimatedOrderCost, 0),
    2,
  );

  return {
    recommendations,
    actionRequired,
    totalEstimatedOrderCost,
    currency: scenario.currency,
  };
}
