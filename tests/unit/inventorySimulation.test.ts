import { describe, expect, it } from 'vitest';
import type { ScenarioDataset } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import {
  advanceSimulationDate,
  appendDemandObservation,
  simulateConsumptionEvent,
  simulateShipmentReceipt,
} from '@/lib/compute/inventorySimulation';
import { applyTransferAction, recomputeNetworkState } from '@/lib/compute/transferLifecycle';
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

  it('preserves dispatched transfers across date advances, shipments, consumption, and demand mutations', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const medXProposal = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    const medYProposal = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-A' && p.targetFacilityId === 'FAC-B' && p.medicineId === 'MED-Y',
    )!;

    const appX = applyTransferAction(initial.scenario, initial.redistribution.proposals, medXProposal.id, 'approve');
    if (!appX.ok) return;
    const dispX = applyTransferAction(appX.evaluation.scenario, appX.proposals, medXProposal.id, 'dispatch');
    if (!dispX.ok) return;
    const appY = applyTransferAction(dispX.evaluation.scenario, dispX.proposals, medYProposal.id, 'approve');
    if (!appY.ok) return;

    // 1. Advance date by 1 day: dispatched MED-X stays in transit with updated countdown; still-valid approved MED-Y stays approved
    const day16 = advanceSimulationDate(appY.evaluation.scenario, 1, DEFAULT_SUPPLY_POLICY, appY.proposals);
    expect(day16.ok).toBe(true);
    if (!day16.ok) return;
    const xAfterAdvance = day16.evaluation.redistribution.proposals.find((p) => p.id === medXProposal.id);
    const yAfterAdvance = day16.evaluation.redistribution.proposals.find((p) => p.id === medYProposal.id);
    expect(xAfterAdvance?.status).toBe('dispatched');
    expect(xAfterAdvance?.effectiveDeliveryDays).toBe(1);
    expect(yAfterAdvance?.status).toBe('approved');
    expect(yAfterAdvance?.scenarioVersion).toBe(day16.evaluation.scenario.version);

    // 2. Simulated shipment, FEFO consumption, and demand update all preserve dispatched transfer
    const afterShip = simulateShipmentReceipt(
      day16.evaluation.scenario,
      {
        facilityId: 'FAC-C',
        medicineId: 'MED-Z',
        batchId: 'BCH-C-NEW',
        quantityUnits: 12,
        arrivalDate: '2026-01-20',
        expiryDate: '2026-05-01',
      },
      DEFAULT_SUPPLY_POLICY,
      day16.evaluation.redistribution.proposals,
    );
    expect(afterShip.ok).toBe(true);
    if (!afterShip.ok) return;

    const afterConsume = simulateConsumptionEvent(
      afterShip.evaluation.scenario,
      { facilityId: 'FAC-C', medicineId: 'MED-X', consumedUnits: 2 },
      DEFAULT_SUPPLY_POLICY,
      afterShip.evaluation.redistribution.proposals,
    );
    expect(afterConsume.ok).toBe(true);
    if (!afterConsume.ok) return;

    const afterDemand = appendDemandObservation(
      afterConsume.evaluation.scenario,
      { facilityId: 'FAC-C', medicineId: 'MED-X', observedDailyDemand: 2.0 },
      DEFAULT_SUPPLY_POLICY,
      afterConsume.evaluation.redistribution.proposals,
    );
    expect(afterDemand.ok).toBe(true);
    if (!afterDemand.ok) return;
    expect(afterDemand.evaluation.scenario.inTransitTransfers).toHaveLength(1);
    expect(
      afterDemand.evaluation.redistribution.proposals.find((p) => p.id === medXProposal.id)?.status,
    ).toBe('dispatched');

    // Receiving the preserved dispatched transfer after multiple mutations succeeds cleanly
    const receivedLate = applyTransferAction(
      afterDemand.evaluation.scenario,
      afterDemand.evaluation.redistribution.proposals,
      medXProposal.id,
      'receive',
    );
    expect(receivedLate.ok).toBe(true);
    if (!receivedLate.ok) return;
    expect(receivedLate.evaluation.scenario.inTransitTransfers ?? []).toHaveLength(0);
    expect(
      receivedLate.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')?.usableStockUnits,
    ).toBe(20);
  });

  it('explicitly revalidates undispatched approved transfers and marks invalidated ones stale with a clear reason', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const medXProposal = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    const app = applyTransferAction(initial.scenario, initial.redistribution.proposals, medXProposal.id, 'approve');
    if (!app.ok) return;

    // Donor consumes enough MED-X to breach reserve/batch availability for the undispatched approved proposal
    const heavyDonorUse = simulateConsumptionEvent(
      app.evaluation.scenario,
      { facilityId: 'FAC-B', medicineId: 'MED-X', consumedUnits: 65 },
      DEFAULT_SUPPLY_POLICY,
      app.proposals,
    );
    expect(heavyDonorUse.ok).toBe(true);
    if (!heavyDonorUse.ok) return;

    const staleProposal = heavyDonorUse.evaluation.redistribution.proposals.find((p) => p.id === medXProposal.id);
    expect(staleProposal?.status).toBe('stale');
    expect(staleProposal?.invalidationReason).toMatch(/source batch|donor protected reserve/i);

    // Advancing simulation date so post-handling shelf life drops below minimum also marks approved proposal stale cleanly
    const tooCloseToExpiry = advanceSimulationDate(app.evaluation.scenario, 16, DEFAULT_SUPPLY_POLICY, app.proposals);
    expect(tooCloseToExpiry.ok).toBe(true);
    if (!tooCloseToExpiry.ok) return;
    const expiryStale = tooCloseToExpiry.evaluation.redistribution.proposals.find((p) => p.id === medXProposal.id);
    expect(expiryStale?.status).toBe('stale');
    expect(expiryStale?.invalidationReason).toMatch(/shelf life/i);
  });

  it('does not fabricate a 90-day expiry date when promoting receipts lacking expiryDate', () => {
    const legacyScenario: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
        rec.facilityId === 'FAC-A' && rec.medicineId === 'MED-X'
          ? {
              ...rec,
              incomingReceipts: [
                {
                  id: 'RCP-NO-EXP',
                  medicineId: 'MED-X',
                  quantityUnits: 25,
                  expectedArrivalDate: '2026-01-16',
                  status: 'committed',
                  batchId: 'BCH-NO-EXP',
                },
              ],
            }
          : rec,
      ),
    };

    const advanced = advanceSimulationDate(legacyScenario, 1);
    expect(advanced.ok).toBe(true);
    if (!advanced.ok) return;

    const facAInv = advanced.evaluation.scenario.inventory.find(
      (i) => i.facilityId === 'FAC-A' && i.medicineId === 'MED-X',
    )!;
    const arrivedBatch = facAInv.batches.find((b) => b.id === 'BCH-NO-EXP')!;
    expect(arrivedBatch.expiryDate).toBeNull();

    // Unknown-expiry stock is conservatively excluded from usableStockUnits (still 5, NOT 30)
    const so = advanced.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')!;
    expect(so.usableStockUnits).toBe(5);
    expect(so.unknownExpiryStockUnits).toBe(25);
    expect(so.reasonCodes).toContain('UNKNOWN_EXPIRY_STOCK_EXCLUDED');
  });
});
