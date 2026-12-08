import type {
  FacilityMedicineInventory,
  ForecastConfidence,
  Medicine,
  RiskLevel,
  ScenarioDataset,
  StockoutAssumptions,
  StockoutReasonCode,
  StockoutResult,
} from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import {
  addDaysToIsoDate,
  assertNonNegativeFinite,
  assertNonNegativeInteger,
  assertPositiveFinite,
  daysBetweenIsoDates,
  isValidIsoDate,
  roundTo,
} from './assertions';
import { evaluateIncomingReceipts } from './receiptSchedule';

export function computeAverageConsumption(history: readonly number[]): number {
  if (history.length === 0) throw new RangeError('consumptionHistory must not be empty.');
  let total = 0;
  for (const entry of history) {
    assertNonNegativeFinite(entry, 'consumptionHistory entry');
    total += entry;
  }
  return roundTo(total / history.length, 2);
}

export function computeEmaConsumption(
  history: readonly number[],
  alpha: number = DEFAULT_SUPPLY_POLICY.emaAlpha,
): number {
  if (history.length === 0) throw new RangeError('consumptionHistory must not be empty.');
  assertPositiveFinite(alpha, 'emaAlpha');
  if (alpha > 1) throw new RangeError('emaAlpha must be <= 1.');
  const first = history[0];
  if (first === undefined) throw new RangeError('consumptionHistory must not be empty.');
  assertNonNegativeFinite(first, 'consumptionHistory entry');
  let ema = first;
  for (let i = 1; i < history.length; i += 1) {
    const val = history[i];
    if (val === undefined) continue;
    assertNonNegativeFinite(val, 'consumptionHistory entry');
    ema = alpha * val + (1 - alpha) * ema;
  }
  return roundTo(ema, 2);
}

export function deriveUsableAndExpiredStock(
  record: FacilityMedicineInventory,
  referenceDate: string,
): {
  readonly usableStockUnits: number;
  readonly expiredStockUnits: number;
  readonly unknownExpiryStockUnits: number;
} {
  if (!isValidIsoDate(referenceDate)) {
    throw new RangeError('referenceDate must be a valid ISO YYYY-MM-DD date.');
  }
  let usableStockUnits = 0;
  let expiredStockUnits = 0;
  let unknownExpiryStockUnits = 0;
  for (const batch of record.batches) {
    if (batch.medicineId !== record.medicineId) {
      throw new RangeError(`Batch '${batch.id}' medicineId '${batch.medicineId}' does not match '${record.medicineId}'.`);
    }
    assertNonNegativeInteger(batch.quantityUnits, `batch '${batch.id}' quantityUnits`);
    if (batch.expiryDate === null) {
      unknownExpiryStockUnits += batch.quantityUnits;
      continue;
    }
    const daysUntilExpiry = daysBetweenIsoDates(referenceDate, batch.expiryDate);
    if (daysUntilExpiry > 0) usableStockUnits += batch.quantityUnits;
    else expiredStockUnits += batch.quantityUnits;
  }
  return { usableStockUnits, expiredStockUnits, unknownExpiryStockUnits };
}

export function classifyForecastConfidence(
  historyLength: number,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): ForecastConfidence {
  assertNonNegativeInteger(historyLength, 'historyLength');
  if (historyLength === 0) return 'none';
  if (historyLength < policy.shortHistoryThresholdDays) return 'low';
  if (historyLength < policy.highConfidenceHistoryDays) return 'medium';
  return 'high';
}

export function classifyStockoutRisk(
  daysOfCover: number,
  leadTimeDays: number,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): 'Critical' | 'Warning' | 'Watch' | 'Healthy' {
  assertNonNegativeFinite(daysOfCover, 'daysOfCover');
  assertPositiveFinite(leadTimeDays, 'leadTimeDays');
  const criticalThreshold = Math.max(
    policy.stockoutCriticalFloorDays,
    leadTimeDays * policy.stockoutCriticalLeadTimeFactor,
  );
  if (daysOfCover <= criticalThreshold) return 'Critical';
  if (daysOfCover <= leadTimeDays + policy.stockoutWarningBufferDays) return 'Warning';
  if (daysOfCover <= leadTimeDays + policy.stockoutWatchBufferDays) return 'Watch';
  return 'Healthy';
}

function buildAssumptions(
  referenceDate: string,
  historyLength: number,
  leadTimeDays: number,
  policy: SupplyPolicyConfig,
): StockoutAssumptions {
  return {
    referenceDate,
    forecastMethod: 'ema',
    emaAlpha: policy.emaAlpha,
    historyLength,
    leadTimeDays,
    warningBufferDays: policy.stockoutWarningBufferDays,
    watchBufferDays: policy.stockoutWatchBufferDays,
    criticalFloorDays: policy.stockoutCriticalFloorDays,
    criticalLeadTimeFactor: policy.stockoutCriticalLeadTimeFactor,
    receiptInclusionRule: 'committed_and_arriving_before_projected_stockout',
  };
}

export function predictStockout(
  record: FacilityMedicineInventory,
  medicine: Medicine,
  referenceDate: string,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): StockoutResult {
  if (record.medicineId !== medicine.id) {
    throw new RangeError(`Inventory medicineId '${record.medicineId}' does not match '${medicine.id}'.`);
  }
  assertPositiveFinite(medicine.leadTimeDays, 'medicine.leadTimeDays');
  const { usableStockUnits, expiredStockUnits, unknownExpiryStockUnits } = deriveUsableAndExpiredStock(
    record,
    referenceDate,
  );
  const historyLength = record.consumptionHistory.length;
  const forecastConfidence = classifyForecastConfidence(historyLength, policy);
  const assumptions = buildAssumptions(referenceDate, historyLength, medicine.leadTimeDays, policy);
  const reasonCodes: StockoutReasonCode[] = [];
  if (usableStockUnits === 0) reasonCodes.push('ZERO_USABLE_STOCK');
  if (expiredStockUnits > 0) reasonCodes.push('EXPIRED_BATCHES_EXCLUDED');
  if (unknownExpiryStockUnits > 0) reasonCodes.push('UNKNOWN_EXPIRY_STOCK_EXCLUDED');

  const sharedBase = {
    facilityId: record.facilityId,
    medicineId: record.medicineId,
    usableStockUnits,
    expiredStockUnits,
    unknownExpiryStockUnits,
    leadTimeDays: medicine.leadTimeDays,
    safetyBufferDays: policy.stockoutWarningBufferDays,
    historyLength,
    forecastMethod: 'ema' as const,
    alpha: policy.emaAlpha,
    forecastConfidence,
    assumptions,
  };

  if (historyLength === 0) {
    const receiptCheck = evaluateIncomingReceipts(record, usableStockUnits, 0, referenceDate);
    reasonCodes.push('EMPTY_CONSUMPTION_HISTORY');
    return {
      ...sharedBase,
      state: 'unknown_demand',
      countedInboundUnits: 0,
      countedReceiptIds: [],
      ignoredReceipts: receiptCheck.ignoredReceipts,
      reasonCodes,
      forecastDailyDemand: null,
      avgDailyConsumption: null,
      unassistedDaysOfCover: null,
      effectiveDaysOfCover: null,
      projectedStockoutDate: null,
      riskLevel: 'Unknown',
      isAtRisk: false,
    };
  }

  const avgDailyConsumption = computeAverageConsumption(record.consumptionHistory);
  const forecastDailyDemand = computeEmaConsumption(record.consumptionHistory, policy.emaAlpha);
  if (forecastConfidence === 'low') reasonCodes.push('SHORT_HISTORY_LOW_CONFIDENCE');

  if (forecastDailyDemand === 0) {
    const receiptCheck = evaluateIncomingReceipts(record, usableStockUnits, 0, referenceDate);
    reasonCodes.push('ZERO_FORECAST_DEMAND');
    return {
      ...sharedBase,
      state: 'no_demand',
      countedInboundUnits: 0,
      countedReceiptIds: [],
      ignoredReceipts: receiptCheck.ignoredReceipts,
      reasonCodes,
      forecastDailyDemand: 0,
      avgDailyConsumption,
      unassistedDaysOfCover: null,
      effectiveDaysOfCover: null,
      projectedStockoutDate: null,
      riskLevel: 'Healthy',
      isAtRisk: false,
    };
  }

  const unassistedDaysOfCover = usableStockUnits === 0 ? 0 : roundTo(usableStockUnits / forecastDailyDemand, 1);
  const receiptCheck = evaluateIncomingReceipts(record, usableStockUnits, forecastDailyDemand, referenceDate);
  const effectiveStock = usableStockUnits + receiptCheck.countedInboundUnits;
  const effectiveDaysOfCover = effectiveStock === 0 ? 0 : roundTo(effectiveStock / forecastDailyDemand, 1);
  if (receiptCheck.countedInboundUnits > 0) reasonCodes.push('INBOUND_RECEIPT_EXTENDS_RUNWAY');

  const riskLevel = classifyStockoutRisk(effectiveDaysOfCover, medicine.leadTimeDays, policy);
  if (riskLevel === 'Critical') reasonCodes.push('BELOW_CRITICAL_RUNWAY');
  if (effectiveDaysOfCover <= medicine.leadTimeDays) reasonCodes.push('BELOW_LEAD_TIME');
  else if (riskLevel === 'Warning') reasonCodes.push('WITHIN_LEAD_TIME_WARNING_BUFFER');
  else if (riskLevel === 'Watch') reasonCodes.push('WITHIN_WATCH_BUFFER');
  else reasonCodes.push('SUFFICIENT_RUNWAY');

  return {
    ...sharedBase,
    state: 'forecasted',
    countedInboundUnits: receiptCheck.countedInboundUnits,
    countedReceiptIds: receiptCheck.countedReceiptIds,
    ignoredReceipts: receiptCheck.ignoredReceipts,
    reasonCodes,
    forecastDailyDemand,
    avgDailyConsumption,
    unassistedDaysOfCover,
    effectiveDaysOfCover,
    projectedStockoutDate: addDaysToIsoDate(referenceDate, Math.floor(effectiveDaysOfCover)),
    riskLevel,
    isAtRisk: riskLevel === 'Critical' || riskLevel === 'Warning',
  };
}

const RISK_SORT_RANK: Record<RiskLevel, number> = {
  Critical: 0,
  Warning: 1,
  Watch: 2,
  Healthy: 3,
  Unknown: 4,
};

export function predictAllStockouts(
  scenario: ScenarioDataset,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): readonly StockoutResult[] {
  const facilityIds = new Set(scenario.facilities.map((f) => f.id));
  const medicineMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const results: StockoutResult[] = [];

  for (const record of scenario.inventory) {
    if (!facilityIds.has(record.facilityId)) {
      throw new RangeError(`Inventory record references missing facility '${record.facilityId}'.`);
    }
    const medicine = medicineMap.get(record.medicineId);
    if (!medicine) {
      throw new RangeError(`Inventory record references missing medicine '${record.medicineId}'.`);
    }
    results.push(predictStockout(record, medicine, scenario.referenceDate, policy));
  }

  return results.sort((a, b) => {
    const rankDiff = RISK_SORT_RANK[a.riskLevel] - RISK_SORT_RANK[b.riskLevel];
    if (rankDiff !== 0) return rankDiff;
    const aDays = a.effectiveDaysOfCover ?? Number.POSITIVE_INFINITY;
    const bDays = b.effectiveDaysOfCover ?? Number.POSITIVE_INFINITY;
    if (aDays !== bDays) return aDays - bDays;
    return a.facilityId.localeCompare(b.facilityId) || a.medicineId.localeCompare(b.medicineId);
  });
}
