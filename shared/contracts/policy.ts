/**
 * Named policy configuration inputs for MedFlow's deterministic engines.
 * No engine may embed hidden magic buffer or threshold numbers.
 */
export interface SupplyPolicyConfig {
  readonly emaAlpha: number;
  readonly shortHistoryThresholdDays: number;
  readonly highConfidenceHistoryDays: number;
  readonly stockoutCriticalFloorDays: number;
  readonly stockoutCriticalLeadTimeFactor: number;
  readonly stockoutWarningBufferDays: number;
  readonly stockoutWatchBufferDays: number;
  readonly donorSafetyBufferDays: number;
  readonly redistributionTargetBufferDays: number;
  readonly handlingBufferHours: number;
  readonly minPostHandlingShelfLifeDays: number;
  readonly arrivalSafetyMarginDays: number;
  readonly minTransferUnits: number;
  readonly procurementSafetyStockDays: number;
  readonly procurementTargetCoverageDays: number;
  readonly expiryUrgentWindowDays: number;
  readonly expiryNearWindowDays: number;
}

export const DEFAULT_SUPPLY_POLICY: SupplyPolicyConfig = {
  emaAlpha: 0.35,
  shortHistoryThresholdDays: 7,
  highConfidenceHistoryDays: 14,
  stockoutCriticalFloorDays: 4,
  stockoutCriticalLeadTimeFactor: 0.7,
  stockoutWarningBufferDays: 3,
  stockoutWatchBufferDays: 10,
  donorSafetyBufferDays: 7,
  redistributionTargetBufferDays: 10,
  handlingBufferHours: 24,
  minPostHandlingShelfLifeDays: 2,
  arrivalSafetyMarginDays: 1,
  minTransferUnits: 1,
  procurementSafetyStockDays: 5,
  procurementTargetCoverageDays: 21,
  expiryUrgentWindowDays: 7,
  expiryNearWindowDays: 30,
} as const;
