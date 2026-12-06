import { describe, expect, it } from 'vitest';
import type { FacilityMedicineInventory, Medicine } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import {
  classifyForecastConfidence,
  computeAverageConsumption,
  computeEmaConsumption,
  predictAllStockouts,
  predictStockout,
} from '@/lib/compute/stockoutEngine';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { REGIONAL_SCENARIO } from '@/lib/constants/regionalScenario';

const REF_DATE = '2026-01-15';
const SAMPLE_MED: Medicine = {
  id: 'MED-TEST',
  name: 'Test Medicine (Simulated)',
  strength: '1 g',
  dosageForm: 'Vial',
  unit: 'vials',
  storageRequirement: 'ambient',
  leadTimeDays: 6,
  unitCost: 20,
};

function makeRecord(overrides: Partial<FacilityMedicineInventory> = {}): FacilityMedicineInventory {
  return {
    facilityId: 'FAC-TEST',
    medicineId: 'MED-TEST',
    batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 20, expiryDate: '2026-03-01' }],
    consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
    incomingReceipts: [],
    ...overrides,
  };
}

describe('stockoutEngine', () => {
  it('computes EMA with alpha = 0.35 and alpha = 1.0 boundary and rejects invalid alpha', () => {
    expect(computeEmaConsumption([10, 20], 0.35)).toBe(13.5);
    expect(computeEmaConsumption([10, 20], 1.0)).toBe(20);
    expect(computeAverageConsumption([10, 20])).toBe(15);
    expect(() => computeEmaConsumption([10, 20], 0)).toThrow(RangeError);
    expect(() => computeEmaConsumption([10, 20], 1.1)).toThrow(RangeError);
  });

  it('reproduces benchmark FAC-A MED-X 4.0-day critical shortage and sorts all benchmark predictions', () => {
    const predictions = predictAllStockouts(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    expect(predictions).toHaveLength(9);

    const facAMedX = predictions.find((p) => p.facilityId === 'FAC-A' && p.medicineId === 'MED-X');
    expect(facAMedX).toBeDefined();
    expect(facAMedX?.state).toBe('forecasted');
    if (facAMedX?.state === 'forecasted') {
      expect(facAMedX.usableStockUnits).toBe(5);
      expect(facAMedX.forecastDailyDemand).toBe(1.25);
      expect(facAMedX.unassistedDaysOfCover).toBe(4.0);
      expect(facAMedX.effectiveDaysOfCover).toBe(4.0);
      expect(facAMedX.riskLevel).toBe('Critical');
      expect(facAMedX.isAtRisk).toBe(true);
      expect(facAMedX.forecastConfidence).toBe('medium');
      expect(facAMedX.projectedStockoutDate).toBe('2026-01-19');
    }
  });

  it('evaluates regional scenario including zero-stock FAC-D MED-INS', () => {
    const predictions = predictAllStockouts(REGIONAL_SCENARIO, DEFAULT_SUPPLY_POLICY);
    expect(predictions).toHaveLength(12);
    const facDIns = predictions.find((p) => p.facilityId === 'FAC-D' && p.medicineId === 'MED-INS');
    expect(facDIns?.usableStockUnits).toBe(0);
    expect(facDIns?.riskLevel).toBe('Critical');
    expect(facDIns?.effectiveDaysOfCover).toBe(0);
  });

  it('handles empty history, zero demand without 999 sentinel, and expired batch exclusion', () => {
    const emptyRes = predictStockout(makeRecord({ consumptionHistory: [] }), SAMPLE_MED, REF_DATE);
    expect(emptyRes.state).toBe('unknown_demand');
    expect(emptyRes.forecastDailyDemand).toBeNull();
    expect(emptyRes.effectiveDaysOfCover).toBeNull();
    expect(emptyRes.riskLevel).toBe('Unknown');
    expect(emptyRes.reasonCodes).toContain('EMPTY_CONSUMPTION_HISTORY');

    const zeroDemandRes = predictStockout(makeRecord({ consumptionHistory: [0, 0, 0, 0, 0, 0, 0] }), SAMPLE_MED, REF_DATE);
    expect(zeroDemandRes.state).toBe('no_demand');
    expect(zeroDemandRes.forecastDailyDemand).toBe(0);
    expect(zeroDemandRes.effectiveDaysOfCover).toBeNull();
    expect(zeroDemandRes.riskLevel).toBe('Healthy');

    const expiredRes = predictStockout(
      makeRecord({
        batches: [
          { id: 'B-EXP', medicineId: 'MED-TEST', quantityUnits: 50, expiryDate: '2026-01-15' },
          { id: 'B-OK', medicineId: 'MED-TEST', quantityUnits: 4, expiryDate: '2026-02-01' },
        ],
      }),
      SAMPLE_MED,
      REF_DATE,
    );
    expect(expiredRes.usableStockUnits).toBe(4);
    expect(expiredRes.expiredStockUnits).toBe(50);
    expect(expiredRes.reasonCodes).toContain('EXPIRED_BATCHES_EXCLUDED');

    const zeroStockRes = predictStockout(makeRecord({ batches: [] }), SAMPLE_MED, REF_DATE);
    expect(zeroStockRes.state).toBe('forecasted');
    if (zeroStockRes.state === 'forecasted') {
      expect(zeroStockRes.usableStockUnits).toBe(0);
      expect(zeroStockRes.effectiveDaysOfCover).toBe(0);
      expect(zeroStockRes.riskLevel).toBe('Critical');
      expect(zeroStockRes.reasonCodes).toContain('ZERO_USABLE_STOCK');
    }
  });

  it('classifies risk accurately before, at, and after replenishment lead time', () => {
    const atCritical = predictStockout(makeRecord({ batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 8, expiryDate: '2026-03-01' }] }), SAMPLE_MED, REF_DATE);
    const atLeadTime = predictStockout(makeRecord({ batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 12, expiryDate: '2026-03-01' }] }), SAMPLE_MED, REF_DATE);
    const atWarning = predictStockout(makeRecord({ batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 18, expiryDate: '2026-03-01' }] }), SAMPLE_MED, REF_DATE);
    const atWatch = predictStockout(makeRecord({ batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 32, expiryDate: '2026-03-01' }] }), SAMPLE_MED, REF_DATE);
    const atHealthy = predictStockout(makeRecord({ batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 34, expiryDate: '2026-03-01' }] }), SAMPLE_MED, REF_DATE);

    expect(atCritical.riskLevel).toBe('Critical');
    expect(atLeadTime.riskLevel).toBe('Warning');
    expect(atWarning.riskLevel).toBe('Warning');
    expect(atWatch.riskLevel).toBe('Watch');
    expect(atHealthy.riskLevel).toBe('Healthy');
  });

  it('counts only committed incoming receipts arriving before projected shortage', () => {
    const rec = makeRecord({
      batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 6, expiryDate: '2026-03-01' }],
      incomingReceipts: [
        { id: 'R-COMMIT-EARLY', medicineId: 'MED-TEST', quantityUnits: 20, expectedArrivalDate: '2026-01-17', status: 'committed' },
        { id: 'R-PLANNED', medicineId: 'MED-TEST', quantityUnits: 40, expectedArrivalDate: '2026-01-16', status: 'planned' },
        { id: 'R-PAST', medicineId: 'MED-TEST', quantityUnits: 40, expectedArrivalDate: '2026-01-14', status: 'committed' },
        { id: 'R-LATE', medicineId: 'MED-TEST', quantityUnits: 40, expectedArrivalDate: '2026-02-05', status: 'committed' },
      ],
    });
    const res = predictStockout(rec, SAMPLE_MED, REF_DATE);
    expect(res.state).toBe('forecasted');
    if (res.state === 'forecasted') {
      expect(res.unassistedDaysOfCover).toBe(3.0);
      expect(res.countedInboundUnits).toBe(20);
      expect(res.countedReceiptIds).toEqual(['R-COMMIT-EARLY']);
      expect(res.effectiveDaysOfCover).toBe(13.0);
      expect(res.riskLevel).toBe('Watch');
      expect(res.ignoredReceipts.map((r) => r.reasonCode)).toEqual([
        'RECEIPT_PAST_DUE',
        'RECEIPT_NOT_COMMITTED',
        'RECEIPT_ARRIVES_AFTER_STOCKOUT',
      ]);
    }
  });

  it('separates forecast confidence from risk severity and rejects invalid numeric or missing references', () => {
    expect(classifyForecastConfidence(3)).toBe('low');
    expect(classifyForecastConfidence(7)).toBe('medium');
    expect(classifyForecastConfidence(14)).toBe('high');

    const shortHistory = predictStockout(
      makeRecord({
        batches: [{ id: 'B-1', medicineId: 'MED-TEST', quantityUnits: 100, expiryDate: '2026-05-01' }],
        consumptionHistory: [2, 2, 2],
      }),
      SAMPLE_MED,
      REF_DATE,
    );
    expect(shortHistory.riskLevel).toBe('Healthy');
    expect(shortHistory.forecastConfidence).toBe('low');
    expect(shortHistory.reasonCodes).toContain('SHORT_HISTORY_LOW_CONFIDENCE');

    expect(() => predictStockout(makeRecord({ consumptionHistory: [-1, 2] }), SAMPLE_MED, REF_DATE)).toThrow(RangeError);
    expect(() => predictStockout(makeRecord({ consumptionHistory: [Number.NaN] }), SAMPLE_MED, REF_DATE)).toThrow(RangeError);
    expect(() =>
      predictAllStockouts({
        ...BENCHMARK_SCENARIO,
        inventory: [{ ...BENCHMARK_SCENARIO.inventory[0]!, facilityId: 'FAC-MISSING' }],
      }),
    ).toThrow(RangeError);
  });
});
