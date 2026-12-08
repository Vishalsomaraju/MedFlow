import type { RiskLevel, SupportedCurrency } from './domain';

export type ExpiryAction =
  | 'QuarantineExpired'
  | 'VerifyBatchExpiry'
  | 'UrgentIntervention'
  | 'RedistributeBeforeExpiry'
  | 'PrioritizeFefo'
  | 'NormalRotation'
  | 'ReviewDemandHistory';

export type BatchExpiryReasonCode =
  | 'BATCH_ALREADY_EXPIRED'
  | 'UNKNOWN_EXPIRY_DATE'
  | 'EMPTY_CONSUMPTION_HISTORY'
  | 'ZERO_FORECAST_DEMAND'
  | 'CONSUMED_BEFORE_EXPIRY'
  | 'PARTIAL_WASTAGE_PROJECTED'
  | 'NO_REMAINING_WINDOW_AFTER_PRIOR_BATCHES'
  | 'WITHIN_URGENT_EXPIRY_WINDOW'
  | 'WITHIN_NEAR_EXPIRY_WINDOW';

export interface ExpiryAssumptions {
  readonly referenceDate: string;
  readonly currency: SupportedCurrency;
  readonly forecastMethod: 'ema';
  readonly emaAlpha: number;
  readonly urgentWindowDays: number;
  readonly nearWindowDays: number;
  readonly valuationBasis: 'estimated_unit_cost';
}

export interface BatchExpiryAssessment {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly batchId: string;
  readonly batchQuantityUnits: number;
  readonly expiryDate: string | null;
  readonly daysUntilExpiry: number | null;
  readonly isExpired: boolean;
  readonly fefoOrderIndex: number;
  readonly forecastDailyDemand: number | null;
  readonly timelineStartDay: number | null;
  readonly timelineEndDay: number | null;
  readonly availableWindowDays: number | null;
  readonly demandAllocatedUnits: number | null;
  readonly consumedUnits: number | null;
  readonly remainingAtExpiryUnits: number | null;
  readonly atRiskWastageUnits: number;
  readonly expiredUnits: number;
  readonly estimatedAtRiskValue: number;
  readonly estimatedExpiredValue: number;
  readonly currency: SupportedCurrency;
  readonly isEstimate: true;
  readonly recommendedAction: ExpiryAction;
  readonly riskLevel: RiskLevel;
  readonly reasonCodes: readonly BatchExpiryReasonCode[];
}

export interface FacilityMedicineExpirySummary {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly usableStockUnits: number;
  readonly expiredStockUnits: number;
  readonly forecastDailyDemand: number | null;
  readonly totalDemandAllocatedUnits: number | null;
  readonly totalConsumedBeforeExpiryUnits: number | null;
  readonly totalAtRiskWastageUnits: number;
  readonly totalEstimatedAtRiskValue: number;
  readonly totalEstimatedExpiredValue: number;
  readonly currency: SupportedCurrency;
  readonly isEstimate: true;
  readonly batches: readonly BatchExpiryAssessment[];
  readonly assumptions: ExpiryAssumptions;
}
