import type { ValidationIssue, ValidationResult } from '@shared/contracts/domain';
import type { SupplyPolicyConfig } from '@shared/contracts/policy';
import { isPlainRecord, pushIssue, readFiniteNumber, readInteger } from './primitives';

export function validatePolicyConfig(input: unknown): ValidationResult<SupplyPolicyConfig> {
  const issues: ValidationIssue[] = [];
  if (!isPlainRecord(input)) {
    return { ok: false, issues: [{ path: 'policy', message: 'must be an object' }] };
  }

  const emaAlpha = readFiniteNumber(input, 'emaAlpha', 'policy.emaAlpha', 0, 1, false, issues);
  const shortHistoryThresholdDays = readInteger(input, 'shortHistoryThresholdDays', 'policy.shortHistoryThresholdDays', 1, 90, issues);
  const highConfidenceHistoryDays = readInteger(input, 'highConfidenceHistoryDays', 'policy.highConfidenceHistoryDays', 1, 365, issues);
  const stockoutCriticalFloorDays = readFiniteNumber(input, 'stockoutCriticalFloorDays', 'policy.stockoutCriticalFloorDays', 0, 90, true, issues);
  const stockoutCriticalLeadTimeFactor = readFiniteNumber(input, 'stockoutCriticalLeadTimeFactor', 'policy.stockoutCriticalLeadTimeFactor', 0, 5, true, issues);
  const stockoutWarningBufferDays = readFiniteNumber(input, 'stockoutWarningBufferDays', 'policy.stockoutWarningBufferDays', 0, 90, true, issues);
  const stockoutWatchBufferDays = readFiniteNumber(input, 'stockoutWatchBufferDays', 'policy.stockoutWatchBufferDays', 0, 180, true, issues);
  const donorSafetyBufferDays = readFiniteNumber(input, 'donorSafetyBufferDays', 'policy.donorSafetyBufferDays', 0, 90, true, issues);
  const redistributionTargetBufferDays = readFiniteNumber(input, 'redistributionTargetBufferDays', 'policy.redistributionTargetBufferDays', 0, 90, true, issues);
  const handlingBufferHours = readFiniteNumber(input, 'handlingBufferHours', 'policy.handlingBufferHours', 0, 168, true, issues);
  const minPostHandlingShelfLifeDays = readFiniteNumber(input, 'minPostHandlingShelfLifeDays', 'policy.minPostHandlingShelfLifeDays', 0, 90, true, issues);
  const arrivalSafetyMarginDays = readFiniteNumber(input, 'arrivalSafetyMarginDays', 'policy.arrivalSafetyMarginDays', 0, 30, true, issues);
  const minTransferUnits = readInteger(input, 'minTransferUnits', 'policy.minTransferUnits', 1, 10_000, issues);
  const procurementSafetyStockDays = readFiniteNumber(input, 'procurementSafetyStockDays', 'policy.procurementSafetyStockDays', 0, 90, true, issues);
  const procurementTargetCoverageDays = readFiniteNumber(input, 'procurementTargetCoverageDays', 'policy.procurementTargetCoverageDays', 1, 180, true, issues);
  const expiryUrgentWindowDays = readInteger(input, 'expiryUrgentWindowDays', 'policy.expiryUrgentWindowDays', 1, 90, issues);
  const expiryNearWindowDays = readInteger(input, 'expiryNearWindowDays', 'policy.expiryNearWindowDays', 1, 365, issues);

  if (
    shortHistoryThresholdDays !== null &&
    highConfidenceHistoryDays !== null &&
    shortHistoryThresholdDays > highConfidenceHistoryDays
  ) {
    pushIssue(issues, 'policy.highConfidenceHistoryDays', 'must be >= shortHistoryThresholdDays');
  }
  if (
    stockoutWarningBufferDays !== null &&
    stockoutWatchBufferDays !== null &&
    stockoutWarningBufferDays > stockoutWatchBufferDays
  ) {
    pushIssue(issues, 'policy.stockoutWatchBufferDays', 'must be >= stockoutWarningBufferDays');
  }
  if (
    expiryUrgentWindowDays !== null &&
    expiryNearWindowDays !== null &&
    expiryUrgentWindowDays > expiryNearWindowDays
  ) {
    pushIssue(issues, 'policy.expiryNearWindowDays', 'must be >= expiryUrgentWindowDays');
  }

  if (
    issues.length > 0 ||
    emaAlpha === null ||
    shortHistoryThresholdDays === null ||
    highConfidenceHistoryDays === null ||
    stockoutCriticalFloorDays === null ||
    stockoutCriticalLeadTimeFactor === null ||
    stockoutWarningBufferDays === null ||
    stockoutWatchBufferDays === null ||
    donorSafetyBufferDays === null ||
    redistributionTargetBufferDays === null ||
    handlingBufferHours === null ||
    minPostHandlingShelfLifeDays === null ||
    arrivalSafetyMarginDays === null ||
    minTransferUnits === null ||
    procurementSafetyStockDays === null ||
    procurementTargetCoverageDays === null ||
    expiryUrgentWindowDays === null ||
    expiryNearWindowDays === null
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      emaAlpha,
      shortHistoryThresholdDays,
      highConfidenceHistoryDays,
      stockoutCriticalFloorDays,
      stockoutCriticalLeadTimeFactor,
      stockoutWarningBufferDays,
      stockoutWatchBufferDays,
      donorSafetyBufferDays,
      redistributionTargetBufferDays,
      handlingBufferHours,
      minPostHandlingShelfLifeDays,
      arrivalSafetyMarginDays,
      minTransferUnits,
      procurementSafetyStockDays,
      procurementTargetCoverageDays,
      expiryUrgentWindowDays,
      expiryNearWindowDays,
    },
  };
}
