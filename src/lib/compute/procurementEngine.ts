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
import { assertNonNegativeFinite, assertPositiveFinite, roundTo } from './assertions';
import {
  appendSupplyPositionReasons,
  computeTimePhasedSupply,
  evaluateBridgeShortage,
} from './procurementPosition';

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
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): InventoryPositionBreakdown {
  const targetHorizonDays = medicine.leadTimeDays + policy.procurementTargetCoverageDays;
  return computeTimePhasedSupply(record, stockout, proposals, referenceDate, targetHorizonDays).breakdown;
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
    procurementHorizonDays: medicine.leadTimeDays + policy.procurementTargetCoverageDays,
    pendingProposalsCountedAsSupply: false,
  };
}

export function evaluateFacilityMedicineProcurement(
  scenario: ScenarioDataset,
  record: FacilityMedicineInventory,
  stockout: StockoutResult,
  medicine: Medicine,
  proposals: readonly TransferProposal[],
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): ProcurementRecommendation {
  const targetHorizonDays = medicine.leadTimeDays + policy.procurementTargetCoverageDays;
  const projection = computeTimePhasedSupply(
    record,
    stockout,
    proposals,
    scenario.referenceDate,
    targetHorizonDays,
  );
  const inventoryPosition = projection.breakdown;
  const assumptions = buildAssumptions(scenario, medicine, policy);
  const reasons: ProcurementReasonCode[] = [];

  if (stockout.state === 'unknown_demand') {
    const noBridge = evaluateBridgeShortage(projection, 0, medicine.leadTimeDays, false);
    appendSupplyPositionReasons(inventoryPosition, noBridge, reasons);
    reasons.push('EMPTY_CONSUMPTION_HISTORY');
    return {
      facilityId: record.facilityId,
      medicineId: medicine.id,
      state: 'unknown_demand',
      forecastDailyDemand: null,
      inventoryPosition,
      bridgeShortage: noBridge,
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
    const noBridge = evaluateBridgeShortage(projection, 0, medicine.leadTimeDays, false);
    appendSupplyPositionReasons(inventoryPosition, noBridge, reasons);
    reasons.push('ZERO_FORECAST_DEMAND');
    return {
      facilityId: record.facilityId,
      medicineId: medicine.id,
      state: 'no_demand',
      forecastDailyDemand: 0,
      inventoryPosition,
      bridgeShortage: noBridge,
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

  const bridgeShortage = evaluateBridgeShortage(projection, demand, medicine.leadTimeDays, needsReorder);
  appendSupplyPositionReasons(inventoryPosition, bridgeShortage, reasons);

  const inventoryDays = inventoryPosition.inventoryPositionUnits / demand;
  const orderByDays = Math.max(0, Math.floor(inventoryDays - medicine.leadTimeDays));
  const immediateThreshold = Math.ceil(demand * medicine.leadTimeDays);
  const urgency: RiskLevel = bridgeShortage.required
    ? 'Critical'
    : !needsReorder
      ? bridgeShortage.boundaryArrivalAtStockout
        ? 'Watch'
        : 'Healthy'
      : inventoryPosition.inventoryPositionUnits <= immediateThreshold
        ? 'Critical'
        : 'Warning';

  reasons.push(needsReorder ? 'AT_OR_BELOW_ROP' : 'ABOVE_ROP');
  if ((needsReorder && orderByDays === 0) || bridgeShortage.required) {
    reasons.push('IMMEDIATE_ORDER_REQUIRED');
  }

  return {
    facilityId: record.facilityId,
    medicineId: medicine.id,
    state: 'evaluated',
    forecastDailyDemand: demand,
    inventoryPosition,
    bridgeShortage,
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
    if (a.bridgeShortage.required !== b.bridgeShortage.required) {
      return Number(b.bridgeShortage.required) - Number(a.bridgeShortage.required);
    }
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
