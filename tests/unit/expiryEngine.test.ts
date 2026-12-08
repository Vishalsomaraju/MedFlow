import { describe, expect, it } from 'vitest';
import type { FacilityMedicineInventory, Medicine } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import { analyzeAllExpiryRisks, assessFacilityMedicineExpiry } from '@/lib/compute/expiryEngine';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { REGIONAL_SCENARIO } from '@/lib/constants/regionalScenario';

const REF_DATE = '2026-01-15';
const SAMPLE_MED: Medicine = {
  id: 'MED-EXP',
  name: 'Expiry Test Vial (Simulated)',
  strength: '500 mg',
  dosageForm: 'Vial',
  unit: 'vials',
  storageRequirement: 'ambient',
  leadTimeDays: 5,
  unitCost: 25,
};

function makeRecord(overrides: Partial<FacilityMedicineInventory> = {}): FacilityMedicineInventory {
  return {
    facilityId: 'FAC-TEST',
    medicineId: 'MED-EXP',
    batches: [{ id: 'B-1', medicineId: 'MED-EXP', quantityUnits: 20, expiryDate: '2026-01-25' }],
    consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
    incomingReceipts: [],
    ...overrides,
  };
}

describe('expiryEngine (FEFO timeline simulation)', () => {
  it('evaluates a single batch at exact demand/expiry boundary and with partial wastage', () => {
    const exactFit = assessFacilityMedicineExpiry(makeRecord(), SAMPLE_MED, REF_DATE, 'USD');
    expect(exactFit.usableStockUnits).toBe(20);
    expect(exactFit.totalConsumedBeforeExpiryUnits).toBe(20);
    expect(exactFit.totalAtRiskWastageUnits).toBe(0);
    expect(exactFit.batches[0]?.recommendedAction).toBe('PrioritizeFefo');
    expect(exactFit.batches[0]?.reasonCodes).toContain('CONSUMED_BEFORE_EXPIRY');

    const oneOver = assessFacilityMedicineExpiry(
      makeRecord({ batches: [{ id: 'B-1', medicineId: 'MED-EXP', quantityUnits: 21, expiryDate: '2026-01-25' }] }),
      SAMPLE_MED,
      REF_DATE,
      'USD',
    );
    expect(oneOver.totalConsumedBeforeExpiryUnits).toBe(20);
    expect(oneOver.totalAtRiskWastageUnits).toBe(1);
    expect(oneOver.totalEstimatedAtRiskValue).toBe(25);
    expect(oneOver.isEstimate).toBe(true);
    expect(oneOver.batches[0]?.recommendedAction).toBe('RedistributeBeforeExpiry');
  });

  it('simulates staggered multi-batch FEFO without advancing timeline by expired units', () => {
    const benchmark = analyzeAllExpiryRisks(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const facBMedX = benchmark.summaries.find((s) => s.facilityId === 'FAC-B' && s.medicineId === 'MED-X');
    expect(facBMedX?.usableStockUnits).toBe(100);
    expect(facBMedX?.totalAtRiskWastageUnits).toBe(24);
    expect(facBMedX?.totalEstimatedAtRiskValue).toBe(672);
    expect(facBMedX?.batches[0]).toMatchObject({
      batchId: 'BCH-B-X01',
      daysUntilExpiry: 18,
      timelineStartDay: 0,
      timelineEndDay: 18,
      demandAllocatedUnits: 36,
      consumedUnits: 36,
      remainingAtExpiryUnits: 24,
      atRiskWastageUnits: 24,
    });
    expect(facBMedX?.batches[1]).toMatchObject({
      batchId: 'BCH-B-X02',
      timelineStartDay: 18,
      timelineEndDay: 38,
      consumedUnits: 40,
      atRiskWastageUnits: 0,
    });

    const regional = analyzeAllExpiryRisks(REGIONAL_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const facAIns = regional.summaries.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-INS');
    expect(facAIns?.batches.map((b) => [b.batchId, b.timelineStartDay, b.consumedUnits, b.atRiskWastageUnits])).toEqual([
      ['BCH-M-INS-0', 0, 4, 6],
      ['BCH-M-INS-1', 2, 34, 21],
      ['BCH-M-INS-2', 19, 30, 0],
    ]);
    expect(facAIns?.totalAtRiskWastageUnits).toBe(27);
    expect(facAIns?.totalEstimatedAtRiskValue).toBe(1188);
  });

  it('sorts same-day expiry batches deterministically by batchId ascending', () => {
    const res = assessFacilityMedicineExpiry(
      makeRecord({
        consumptionHistory: [5, 5, 5, 5, 5, 5, 5],
        batches: [
          { id: 'B-BETA', medicineId: 'MED-EXP', quantityUnits: 15, expiryDate: '2026-01-19' },
          { id: 'B-ALPHA', medicineId: 'MED-EXP', quantityUnits: 10, expiryDate: '2026-01-19' },
        ],
      }),
      SAMPLE_MED,
      REF_DATE,
      'USD',
    );

    expect(res.batches.map((b) => b.batchId)).toEqual(['B-ALPHA', 'B-BETA']);
    expect(res.batches[0]).toMatchObject({
      batchId: 'B-ALPHA',
      fefoOrderIndex: 0,
      timelineStartDay: 0,
      timelineEndDay: 2,
      consumedUnits: 10,
      atRiskWastageUnits: 0,
    });
    expect(res.batches[1]).toMatchObject({
      batchId: 'B-BETA',
      fefoOrderIndex: 1,
      timelineStartDay: 2,
      timelineEndDay: 4,
      availableWindowDays: 2,
      demandAllocatedUnits: 10,
      consumedUnits: 10,
      atRiskWastageUnits: 5,
    });
  });

  it('applies demand once across batches under high demand so total at-risk never double-counts', () => {
    const res = assessFacilityMedicineExpiry(
      makeRecord({
        consumptionHistory: [10, 10, 10, 10, 10, 10, 10],
        batches: [
          { id: 'B-EARLY', medicineId: 'MED-EXP', quantityUnits: 25, expiryDate: '2026-01-18' },
          { id: 'B-LATE', medicineId: 'MED-EXP', quantityUnits: 30, expiryDate: '2026-01-20' },
        ],
      }),
      SAMPLE_MED,
      REF_DATE,
      'USD',
    );

    expect(res.batches[0]).toMatchObject({ batchId: 'B-EARLY', consumedUnits: 25, atRiskWastageUnits: 0 });
    expect(res.batches[1]).toMatchObject({
      batchId: 'B-LATE',
      timelineStartDay: 2.5,
      availableWindowDays: 2.5,
      demandAllocatedUnits: 25,
      consumedUnits: 25,
      atRiskWastageUnits: 5,
    });
    expect(res.totalConsumedBeforeExpiryUnits).toBe(50);
    expect(res.totalAtRiskWastageUnits).toBe(5);
    expect(res.totalAtRiskWastageUnits).toBeLessThanOrEqual(res.usableStockUnits);
  });

  it('handles zero demand, empty demand history, and already-expired batches', () => {
    const zeroDemand = assessFacilityMedicineExpiry(
      makeRecord({ consumptionHistory: [0, 0, 0, 0, 0, 0, 0] }),
      SAMPLE_MED,
      REF_DATE,
      'USD',
    );
    expect(zeroDemand.totalConsumedBeforeExpiryUnits).toBe(0);
    expect(zeroDemand.totalAtRiskWastageUnits).toBe(20);
    expect(zeroDemand.batches[0]?.reasonCodes).toContain('ZERO_FORECAST_DEMAND');

    const emptyHistory = assessFacilityMedicineExpiry(makeRecord({ consumptionHistory: [] }), SAMPLE_MED, REF_DATE, 'USD');
    expect(emptyHistory.forecastDailyDemand).toBeNull();
    expect(emptyHistory.totalAtRiskWastageUnits).toBe(0);
    expect(emptyHistory.batches[0]?.recommendedAction).toBe('ReviewDemandHistory');
    expect(emptyHistory.batches[0]?.reasonCodes).toContain('EMPTY_CONSUMPTION_HISTORY');

    const withExpired = assessFacilityMedicineExpiry(
      makeRecord({
        batches: [
          { id: 'B-OLD', medicineId: 'MED-EXP', quantityUnits: 12, expiryDate: '2026-01-15' },
          { id: 'B-FRESH', medicineId: 'MED-EXP', quantityUnits: 10, expiryDate: '2026-01-25' },
        ],
      }),
      SAMPLE_MED,
      REF_DATE,
      'USD',
    );
    expect(withExpired.usableStockUnits).toBe(10);
    expect(withExpired.expiredStockUnits).toBe(12);
    expect(withExpired.totalEstimatedExpiredValue).toBe(300);
    expect(withExpired.batches[0]).toMatchObject({
      batchId: 'B-OLD',
      isExpired: true,
      expiredUnits: 12,
      atRiskWastageUnits: 0,
      recommendedAction: 'QuarantineExpired',
      riskLevel: 'Critical',
    });
    expect(withExpired.batches[1]).toMatchObject({
      batchId: 'B-FRESH',
      timelineStartDay: 0,
      consumedUnits: 10,
      atRiskWastageUnits: 0,
    });
  });

  it('rounds fractional demand/value cleanly, preserves input immutability, and rejects invalid inputs', () => {
    const frozenRecord = Object.freeze({
      facilityId: 'FAC-F',
      medicineId: 'MED-EXP',
      batches: Object.freeze([
        Object.freeze({ id: 'B-1', medicineId: 'MED-EXP', quantityUnits: 20, expiryDate: '2026-01-25' }),
      ]),
      consumptionHistory: Object.freeze([1.25, 1.25, 1.25, 1.25, 1.25, 1.25, 1.25]),
      incomingReceipts: Object.freeze([]),
    });
    const medFractionalCost: Medicine = { ...SAMPLE_MED, unitCost: 19.335 };
    const res = assessFacilityMedicineExpiry(frozenRecord, medFractionalCost, REF_DATE, 'USD');

    expect(res.batches[0]?.consumedUnits).toBe(12.5);
    expect(res.batches[0]?.remainingAtExpiryUnits).toBe(7.5);
    expect(res.batches[0]?.atRiskWastageUnits).toBe(7);
    expect(res.totalEstimatedAtRiskValue).toBe(135.35);

    expect(() =>
      assessFacilityMedicineExpiry(
        makeRecord({ batches: [{ id: 'B-NEG', medicineId: 'MED-EXP', quantityUnits: -1, expiryDate: '2026-02-01' }] }),
        SAMPLE_MED,
        REF_DATE,
      ),
    ).toThrow(RangeError);
    expect(() =>
      assessFacilityMedicineExpiry(
        makeRecord({ batches: [{ id: 'B-BAD-DATE', medicineId: 'MED-EXP', quantityUnits: 5, expiryDate: '2026-02-30' }] }),
        SAMPLE_MED,
        REF_DATE,
      ),
    ).toThrow(RangeError);
  });

  it('flags unknown-expiry batches explicitly without fabricating a remaining shelf life', () => {
    const res = assessFacilityMedicineExpiry(
      makeRecord({
        batches: [
          { id: 'B-UNVERIFIED', medicineId: 'MED-EXP', quantityUnits: 15, expiryDate: null },
          { id: 'B-KNOWN', medicineId: 'MED-EXP', quantityUnits: 10, expiryDate: '2026-01-25' },
        ],
      }),
      SAMPLE_MED,
      REF_DATE,
      'USD',
    );
    expect(res.usableStockUnits).toBe(10);
    const unknownBatch = res.batches.find((b) => b.batchId === 'B-UNVERIFIED')!;
    expect(unknownBatch.expiryDate).toBeNull();
    expect(unknownBatch.daysUntilExpiry).toBeNull();
    expect(unknownBatch.recommendedAction).toBe('VerifyBatchExpiry');
    expect(unknownBatch.riskLevel).toBe('Unknown');
    expect(unknownBatch.reasonCodes).toContain('UNKNOWN_EXPIRY_DATE');
  });
});
