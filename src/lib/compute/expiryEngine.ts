import type {
  Batch,
  FacilityMedicineInventory,
  Medicine,
  ScenarioDataset,
  SupportedCurrency,
} from '@shared/contracts/domain';
import type {
  BatchExpiryAssessment,
  ExpiryAssumptions,
  FacilityMedicineExpirySummary,
} from '@shared/contracts/expiry';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import {
  assertNonNegativeFinite,
  assertNonNegativeInteger,
  daysBetweenIsoDates,
  isValidIsoDate,
  roundTo,
} from './assertions';
import {
  type BatchWithDays,
  buildBatchReasonCodes,
  buildExpiredBatchAssessment,
  buildUnknownDemandBatchAssessment,
  buildUnknownExpiryBatchAssessment,
  classifyBatchExpiryAction,
} from './expiryAssessmentBuilders';
import { computeEmaConsumption } from './stockoutEngine';

function partitionBatches(
  record: FacilityMedicineInventory,
  referenceDate: string,
): {
  readonly unknownExpirySorted: readonly Batch[];
  readonly expiredSorted: readonly BatchWithDays[];
  readonly usableSorted: readonly BatchWithDays[];
} {
  const unknownExpiry: Batch[] = [];
  const withDays: BatchWithDays[] = [];

  for (const batch of record.batches) {
    if (batch.medicineId !== record.medicineId) {
      throw new RangeError(`Batch '${batch.id}' medicineId '${batch.medicineId}' does not match '${record.medicineId}'.`);
    }
    assertNonNegativeInteger(batch.quantityUnits, `batch '${batch.id}' quantityUnits`);
    if (batch.expiryDate === null) {
      unknownExpiry.push(batch);
    } else {
      withDays.push({ batch, daysUntilExpiry: daysBetweenIsoDates(referenceDate, batch.expiryDate) });
    }
  }

  const unknownExpirySorted = unknownExpiry.sort((a, b) => a.id.localeCompare(b.id));
  const expiredSorted = withDays
    .filter((b) => b.daysUntilExpiry <= 0)
    .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry || a.batch.id.localeCompare(b.batch.id));
  const usableSorted = withDays
    .filter((b) => b.daysUntilExpiry > 0)
    .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry || a.batch.id.localeCompare(b.batch.id));

  return { unknownExpirySorted, expiredSorted, usableSorted };
}

function buildExpiryAssumptions(
  referenceDate: string,
  currency: SupportedCurrency,
  policy: SupplyPolicyConfig,
): ExpiryAssumptions {
  return {
    referenceDate,
    currency,
    forecastMethod: 'ema',
    emaAlpha: policy.emaAlpha,
    urgentWindowDays: policy.expiryUrgentWindowDays,
    nearWindowDays: policy.expiryNearWindowDays,
    valuationBasis: 'estimated_unit_cost',
  };
}

export function assessFacilityMedicineExpiry(
  record: FacilityMedicineInventory,
  medicine: Medicine,
  referenceDate: string,
  currency: SupportedCurrency = 'USD',
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): FacilityMedicineExpirySummary {
  if (record.medicineId !== medicine.id) {
    throw new RangeError(`Inventory medicineId '${record.medicineId}' does not match '${medicine.id}'.`);
  }
  if (!isValidIsoDate(referenceDate)) {
    throw new RangeError('referenceDate must be a valid ISO YYYY-MM-DD date.');
  }
  assertNonNegativeFinite(medicine.unitCost, 'medicine.unitCost');

  const { unknownExpirySorted, expiredSorted, usableSorted } = partitionBatches(record, referenceDate);
  const forecastDailyDemand =
    record.consumptionHistory.length === 0
      ? null
      : computeEmaConsumption(record.consumptionHistory, policy.emaAlpha);

  const assessments: BatchExpiryAssessment[] = [
    ...expiredSorted.map((item) =>
      buildExpiredBatchAssessment(record.facilityId, medicine, item, forecastDailyDemand, currency),
    ),
    ...unknownExpirySorted.map((batch) =>
      buildUnknownExpiryBatchAssessment(record.facilityId, medicine, batch, forecastDailyDemand, currency),
    ),
  ];

  let currentDay = 0;
  let totalDemandAllocated = 0;
  let totalConsumed = 0;

  for (let i = 0; i < usableSorted.length; i += 1) {
    const item = usableSorted[i];
    if (!item) continue;
    if (forecastDailyDemand === null) {
      assessments.push(buildUnknownDemandBatchAssessment(record.facilityId, medicine, item, i, currency));
      continue;
    }

    const availableWindowRaw = Math.max(0, item.daysUntilExpiry - currentDay);
    const demandAllocatedRaw = forecastDailyDemand * availableWindowRaw;
    const consumedRaw = Math.min(item.batch.quantityUnits, demandAllocatedRaw);
    const remainingRounded = roundTo(Math.max(0, item.batch.quantityUnits - consumedRaw), 2);
    const atRiskWastageUnits = Math.min(
      item.batch.quantityUnits,
      Math.max(0, Math.floor(remainingRounded + 1e-9)),
    );
    const startDay = roundTo(currentDay, 2);
    currentDay += forecastDailyDemand > 0 ? consumedRaw / forecastDailyDemand : 0;
    totalDemandAllocated += demandAllocatedRaw;
    totalConsumed += consumedRaw;

    const { recommendedAction, riskLevel } = classifyBatchExpiryAction(
      item.daysUntilExpiry,
      atRiskWastageUnits,
      policy,
    );
    assessments.push({
      facilityId: record.facilityId,
      medicineId: medicine.id,
      batchId: item.batch.id,
      batchQuantityUnits: item.batch.quantityUnits,
      expiryDate: item.batch.expiryDate,
      daysUntilExpiry: item.daysUntilExpiry,
      isExpired: false,
      fefoOrderIndex: i,
      forecastDailyDemand,
      timelineStartDay: startDay,
      timelineEndDay: roundTo(currentDay, 2),
      availableWindowDays: roundTo(availableWindowRaw, 2),
      demandAllocatedUnits: roundTo(demandAllocatedRaw, 2),
      consumedUnits: roundTo(consumedRaw, 2),
      remainingAtExpiryUnits: remainingRounded,
      atRiskWastageUnits,
      expiredUnits: 0,
      estimatedAtRiskValue: roundTo(atRiskWastageUnits * medicine.unitCost, 2),
      estimatedExpiredValue: 0,
      currency,
      isEstimate: true,
      recommendedAction,
      riskLevel,
      reasonCodes: buildBatchReasonCodes(
        item.daysUntilExpiry,
        forecastDailyDemand,
        availableWindowRaw,
        atRiskWastageUnits,
        policy,
      ),
    });
  }

  return {
    facilityId: record.facilityId,
    medicineId: medicine.id,
    usableStockUnits: usableSorted.reduce((sum, b) => sum + b.batch.quantityUnits, 0),
    expiredStockUnits: expiredSorted.reduce((sum, b) => sum + b.batch.quantityUnits, 0),
    forecastDailyDemand,
    totalDemandAllocatedUnits: forecastDailyDemand === null ? null : roundTo(totalDemandAllocated, 2),
    totalConsumedBeforeExpiryUnits: forecastDailyDemand === null ? null : roundTo(totalConsumed, 2),
    totalAtRiskWastageUnits: assessments.reduce((sum, a) => sum + a.atRiskWastageUnits, 0),
    totalEstimatedAtRiskValue: roundTo(assessments.reduce((sum, a) => sum + a.estimatedAtRiskValue, 0), 2),
    totalEstimatedExpiredValue: roundTo(assessments.reduce((sum, a) => sum + a.estimatedExpiredValue, 0), 2),
    currency,
    isEstimate: true,
    batches: assessments,
    assumptions: buildExpiryAssumptions(referenceDate, currency, policy),
  };
}

export function analyzeAllExpiryRisks(
  scenario: ScenarioDataset,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): {
  readonly summaries: readonly FacilityMedicineExpirySummary[];
  readonly batchAssessments: readonly BatchExpiryAssessment[];
} {
  const facilityIds = new Set(scenario.facilities.map((f) => f.id));
  const medicineMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const summaries: FacilityMedicineExpirySummary[] = [];
  const allBatches: BatchExpiryAssessment[] = [];

  for (const record of scenario.inventory) {
    if (!facilityIds.has(record.facilityId)) {
      throw new RangeError(`Inventory record references missing facility '${record.facilityId}'.`);
    }
    const medicine = medicineMap.get(record.medicineId);
    if (!medicine) {
      throw new RangeError(`Inventory record references missing medicine '${record.medicineId}'.`);
    }
    const summary = assessFacilityMedicineExpiry(
      record,
      medicine,
      scenario.referenceDate,
      scenario.currency,
      policy,
    );
    summaries.push(summary);
    allBatches.push(...summary.batches);
  }

  allBatches.sort(
    (a, b) =>
      Number(b.isExpired) - Number(a.isExpired) ||
      b.atRiskWastageUnits - a.atRiskWastageUnits ||
      (a.daysUntilExpiry ?? Number.POSITIVE_INFINITY) - (b.daysUntilExpiry ?? Number.POSITIVE_INFINITY) ||
      a.facilityId.localeCompare(b.facilityId) ||
      a.medicineId.localeCompare(b.medicineId) ||
      a.batchId.localeCompare(b.batchId),
  );

  return { summaries, batchAssessments: allBatches };
}
