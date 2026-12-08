import type { Batch, Medicine, RiskLevel, SupportedCurrency } from '@shared/contracts/domain';
import type {
  BatchExpiryAssessment,
  BatchExpiryReasonCode,
  ExpiryAction,
} from '@shared/contracts/expiry';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import { roundTo } from './assertions';

export interface BatchWithDays {
  readonly batch: Batch;
  readonly daysUntilExpiry: number;
}

export function buildUnknownExpiryBatchAssessment(
  facilityId: string,
  medicine: Medicine,
  batch: Batch,
  forecastDailyDemand: number | null,
  currency: SupportedCurrency,
): BatchExpiryAssessment {
  return {
    facilityId,
    medicineId: medicine.id,
    batchId: batch.id,
    batchQuantityUnits: batch.quantityUnits,
    expiryDate: null,
    daysUntilExpiry: null,
    isExpired: false,
    fefoOrderIndex: -1,
    forecastDailyDemand,
    timelineStartDay: null,
    timelineEndDay: null,
    availableWindowDays: null,
    demandAllocatedUnits: null,
    consumedUnits: null,
    remainingAtExpiryUnits: null,
    atRiskWastageUnits: 0,
    expiredUnits: 0,
    estimatedAtRiskValue: 0,
    estimatedExpiredValue: 0,
    currency,
    isEstimate: true,
    recommendedAction: 'VerifyBatchExpiry',
    riskLevel: 'Unknown',
    reasonCodes: ['UNKNOWN_EXPIRY_DATE'],
  };
}

export function classifyBatchExpiryAction(
  daysUntilExpiry: number,
  atRiskWastageUnits: number,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): { readonly recommendedAction: ExpiryAction; readonly riskLevel: RiskLevel } {
  if (daysUntilExpiry <= 0) {
    return { recommendedAction: 'QuarantineExpired', riskLevel: 'Critical' };
  }
  if (atRiskWastageUnits > 0 && daysUntilExpiry <= policy.expiryUrgentWindowDays) {
    return { recommendedAction: 'UrgentIntervention', riskLevel: 'Critical' };
  }
  if (atRiskWastageUnits > 0 && daysUntilExpiry <= policy.expiryNearWindowDays) {
    return { recommendedAction: 'RedistributeBeforeExpiry', riskLevel: 'Warning' };
  }
  if (atRiskWastageUnits > 0) {
    return { recommendedAction: 'RedistributeBeforeExpiry', riskLevel: 'Watch' };
  }
  if (daysUntilExpiry <= policy.expiryNearWindowDays) {
    return { recommendedAction: 'PrioritizeFefo', riskLevel: 'Watch' };
  }
  return { recommendedAction: 'NormalRotation', riskLevel: 'Healthy' };
}

export function buildExpiredBatchAssessment(
  facilityId: string,
  medicine: Medicine,
  item: BatchWithDays,
  forecastDailyDemand: number | null,
  currency: SupportedCurrency,
): BatchExpiryAssessment {
  const qty = item.batch.quantityUnits;
  return {
    facilityId,
    medicineId: medicine.id,
    batchId: item.batch.id,
    batchQuantityUnits: qty,
    expiryDate: item.batch.expiryDate,
    daysUntilExpiry: item.daysUntilExpiry,
    isExpired: true,
    fefoOrderIndex: -1,
    forecastDailyDemand,
    timelineStartDay: null,
    timelineEndDay: null,
    availableWindowDays: null,
    demandAllocatedUnits: 0,
    consumedUnits: 0,
    remainingAtExpiryUnits: qty,
    atRiskWastageUnits: 0,
    expiredUnits: qty,
    estimatedAtRiskValue: 0,
    estimatedExpiredValue: roundTo(qty * medicine.unitCost, 2),
    currency,
    isEstimate: true,
    recommendedAction: 'QuarantineExpired',
    riskLevel: 'Critical',
    reasonCodes: ['BATCH_ALREADY_EXPIRED'],
  };
}

export function buildUnknownDemandBatchAssessment(
  facilityId: string,
  medicine: Medicine,
  item: BatchWithDays,
  fefoOrderIndex: number,
  currency: SupportedCurrency,
): BatchExpiryAssessment {
  return {
    facilityId,
    medicineId: medicine.id,
    batchId: item.batch.id,
    batchQuantityUnits: item.batch.quantityUnits,
    expiryDate: item.batch.expiryDate,
    daysUntilExpiry: item.daysUntilExpiry,
    isExpired: false,
    fefoOrderIndex,
    forecastDailyDemand: null,
    timelineStartDay: null,
    timelineEndDay: null,
    availableWindowDays: null,
    demandAllocatedUnits: null,
    consumedUnits: null,
    remainingAtExpiryUnits: null,
    atRiskWastageUnits: 0,
    expiredUnits: 0,
    estimatedAtRiskValue: 0,
    estimatedExpiredValue: 0,
    currency,
    isEstimate: true,
    recommendedAction: 'ReviewDemandHistory',
    riskLevel: 'Unknown',
    reasonCodes: ['EMPTY_CONSUMPTION_HISTORY'],
  };
}

export function buildBatchReasonCodes(
  daysUntilExpiry: number,
  forecastDailyDemand: number,
  availableWindowRaw: number,
  atRiskWastageUnits: number,
  policy: SupplyPolicyConfig,
): readonly BatchExpiryReasonCode[] {
  const codes: BatchExpiryReasonCode[] = [];
  if (forecastDailyDemand === 0) {
    codes.push('ZERO_FORECAST_DEMAND');
  } else if (availableWindowRaw <= 0) {
    codes.push('NO_REMAINING_WINDOW_AFTER_PRIOR_BATCHES');
  } else if (atRiskWastageUnits === 0) {
    codes.push('CONSUMED_BEFORE_EXPIRY');
  } else {
    codes.push('PARTIAL_WASTAGE_PROJECTED');
  }
  if (daysUntilExpiry <= policy.expiryUrgentWindowDays) codes.push('WITHIN_URGENT_EXPIRY_WINDOW');
  else if (daysUntilExpiry <= policy.expiryNearWindowDays) codes.push('WITHIN_NEAR_EXPIRY_WINDOW');
  return codes;
}
