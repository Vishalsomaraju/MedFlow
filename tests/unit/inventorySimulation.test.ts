import { describe, expect, it } from 'vitest';
import type { ScenarioDataset } from '@shared/contracts/domain';
import {
  advanceSimulationDate,
  appendDemandObservation,
  simulateConsumptionEvent,
  simulateShipmentReceipt,
} from '@/lib/compute/inventorySimulation';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';

describe('inventorySimulation (Priority Five)', () => {
  it('adds immediate shipment receipt into batch inventory and rejects invalid or duplicate inputs', () => {
    const ok = simulateShipmentReceipt(BENCHMARK_SCENARIO, {
      facilityId: 'FAC-A',
      medicineId: 'MED-X',
      batchId: 'BCH-A-X02',
      quantityUnits: 25,
      arrivalDate: '2026-01-15',
      expiryDate: '2026-04-01',
    });
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    const facAStockout = ok.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')!;
    expect(facAStockout.usableStockUnits).toBe(30);
    expect(ok.evaluation.scenario.version).toBe(2);

    // Duplicate batch ID rejected
    const dup = simulateShipmentReceipt(ok.evaluation.scenario, {
      facilityId: 'FAC-A',
      medicineId: 'MED-X',
      batchId: 'BCH-A-X02',
      quantityUnits: 10,
      arrivalDate: '2026-01-15',
      expiryDate: '2026-04-01',
    });
    expect(dup.ok).toBe(false);

    // Invalid quantity, past arrival, expiry <= arrival, blank batch ID rejected
    expect(
      simulateShipmentReceipt(BENCHMARK_SCENARIO, {
        facilityId: 'FAC-A',
        medicineId: 'MED-X',
        batchId: ' ',
        quantityUnits: 10,
        arrivalDate: '2026-01-15',
        expiryDate: '2026-04-01',
      }).ok,
    ).toBe(false);
    expect(
      simulateShipmentReceipt(BENCHMARK_SCENARIO, {
        facilityId: 'FAC-A',
        medicineId: 'MED-X',
        batchId: 'B-NEG',
        quantityUnits: 0,
        arrivalDate: '2026-01-15',
        expiryDate: '2026-04-01',
      }).ok,
    ).toBe(false);
    expect(
      simulateShipmentReceipt(BENCHMARK_SCENARIO, {
        facilityId: 'FAC-A',
        medicineId: 'MED-X',
        batchId: 'B-PAST',
        quantityUnits: 10,
        arrivalDate: '2026-01-14',
        expiryDate: '2026-04-01',
      }).ok,
    ).toBe(false);
    expect(
      simulateShipmentReceipt(BENCHMARK_SCENARIO, {
        facilityId: 'FAC-A',
        medicineId: 'MED-X',
        batchId: 'B-EXP',
        quantityUnits: 10,
        arrivalDate: '2026-01-16',
        expiryDate: '2026-01-16',
      }).ok,
    ).toBe(false);
  });

  it('keeps future shipment receipts unusable before arrival and converts exact batch provenance upon arrival date', () => {
    const scheduled = simulateShipmentReceipt(BENCHMARK_SCENARIO, {
      facilityId: 'FAC-A',
      medicineId: 'MED-X',
      batchId: 'BCH-FUT-01',
      quantityUnits: 20,
      arrivalDate: '2026-01-17',
      expiryDate: '2026-04-15',
    });
    expect(scheduled.ok).toBe(true);
    if (!scheduled.ok) return;

    // Duplicate against scheduled pending batch is also blocked
    expect(
      simulateShipmentReceipt(scheduled.evaluation.scenario, {
        facilityId: 'FAC-A',
        medicineId: 'MED-X',
        batchId: 'BCH-FUT-01',
        quantityUnits: 5,
        arrivalDate: '2026-01-18',
        expiryDate: '2026-04-15',
      }).ok,
    ).toBe(false);

    // On 2026-01-15 (before arrivalDate 2026-01-17), usable on-hand stock MUST stay 5
    const beforeArrival = scheduled.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')!;
    expect(beforeArrival.usableStockUnits).toBe(5);

    // Advance +1 day to 2026-01-16: still before arrival -> usable stock still 5
    const day16 = advanceSimulationDate(scheduled.evaluation.scenario, 1);
    expect(day16.ok).toBe(true);
    if (!day16.ok) return;
    expect(day16.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')?.usableStockUnits).toBe(5);

    // Advance +1 day to 2026-01-17: shipment arrives and becomes a physical batch in FEFO with original expiry
    const day17 = advanceSimulationDate(day16.evaluation.scenario, 1);
    expect(day17.ok).toBe(true);
    if (!day17.ok) return;
    const facAInv = day17.evaluation.scenario.inventory.find((i) => i.facilityId === 'FAC-A' && i.medicineId === 'MED-X')!;
    expect(facAInv.batches).toContainEqual({
      id: 'BCH-FUT-01',
      medicineId: 'MED-X',
      quantityUnits: 20,
      expiryDate: '2026-04-15',
    });
    expect(day17.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')?.usableStockUnits).toBe(25);
  });

  it('deducts consumption across multiple batches in FEFO order while preserving expired batches and appending history', () => {
    const withExpired: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
        rec.facilityId === 'FAC-B' && rec.medicineId === 'MED-X'
          ? {
              ...rec,
              batches: [
                { id: 'BCH-EXPIRED', medicineId: 'MED-X', quantityUnits: 25, expiryDate: '2026-01-10' },
                ...rec.batches,
              ],
            }
          : rec,
      ),
    };

    // Consume 70 vials from FAC-B MED-X: must skip BCH-EXPIRED, deplete BCH-B-X01 (60 -> 0), take 10 from BCH-B-X02 (40 -> 30)
    const res = simulateConsumptionEvent(withExpired, {
      facilityId: 'FAC-B',
      medicineId: 'MED-X',
      consumedUnits: 70,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const inv = res.evaluation.scenario.inventory.find((i) => i.facilityId === 'FAC-B' && i.medicineId === 'MED-X')!;
    expect(inv.batches.find((b) => b.id === 'BCH-EXPIRED')?.quantityUnits).toBe(25);
    expect(inv.batches.find((b) => b.id === 'BCH-B-X01')?.quantityUnits).toBe(0);
    expect(inv.batches.find((b) => b.id === 'BCH-B-X02')?.quantityUnits).toBe(30);
    expect(inv.consumptionHistory).toEqual([2, 2, 2, 2, 2, 2, 2, 70]);

    // Consuming more than usable stock (30) is rejected cleanly without mutating or creating stock
    const excess = simulateConsumptionEvent(res.evaluation.scenario, {
      facilityId: 'FAC-B',
      medicineId: 'MED-X',
      consumedUnits: 31,
    });
    expect(excess.ok).toBe(false);
  });

  it('appends demand observations without overwriting history or creating stock, and rejects invalid demand', () => {
    const res = appendDemandObservation(BENCHMARK_SCENARIO, {
      facilityId: 'FAC-C',
      medicineId: 'MED-X',
      observedDailyDemand: 5.5,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const inv = res.evaluation.scenario.inventory.find((i) => i.facilityId === 'FAC-C' && i.medicineId === 'MED-X')!;
    expect(inv.consumptionHistory).toEqual([1.4, 1.5, 1.6, 1.5, 1.5, 1.5, 1.5, 5.5]);
    // Physical batch stock unchanged (no synthetic stock created)
    expect(inv.batches[0]?.quantityUnits).toBe(20);
    // EMA forecast updated from 1.5 -> 0.35*5.5 + 0.65*1.5 = 2.90
    const so = res.evaluation.stockouts.find((s) => s.facilityId === 'FAC-C' && s.medicineId === 'MED-X')!;
    expect(so.forecastDailyDemand).toBe(2.9);

    expect(
      appendDemandObservation(BENCHMARK_SCENARIO, {
        facilityId: 'FAC-C',
        medicineId: 'MED-X',
        observedDailyDemand: -1,
      }).ok,
    ).toBe(false);
    expect(
      appendDemandObservation(BENCHMARK_SCENARIO, {
        facilityId: 'FAC-C',
        medicineId: 'MED-X',
        observedDailyDemand: Number.NaN,
      }).ok,
    ).toBe(false);
  });
});
