import { beforeEach, describe, expect, it } from 'vitest';
import type { ScenarioDataset } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import { applyTransferAction, recomputeNetworkState, restoreScenarioWithOverrides } from '@/lib/compute/transferLifecycle';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import {
  clearSimulationState,
  loadSimulationState,
  saveSimulationState,
} from '@/services/storageService';

describe('storageService & scenario-derived restoration (Priority One)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists minimal v2 overrides and restores regenerated approved/dispatched/rejected proposals faithfully', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const p1 = initial.redistribution.proposals[0]!;
    const approved = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'approve');
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;

    const saved = saveSimulationState('benchmark', approved.evaluation.scenario, approved.proposals);
    expect(saved.ok).toBe(true);

    const rawStored = JSON.parse(window.localStorage.getItem('medflow:simulation:v2:benchmark')!) as Record<string, unknown>;
    expect(rawStored['schemaVersion']).toBe(2);
    expect(rawStored['proposalOverrides']).toEqual([{ id: p1.id, status: 'approved', scenarioVersion: 1 }]);
    expect(rawStored['proposals']).toBeUndefined();

    const loaded = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(loaded.recoveredFromError).toBe(false);
    const restored = restoreScenarioWithOverrides(loaded.scenario, loaded.proposalOverrides, DEFAULT_SUPPLY_POLICY);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    expect(restored.evaluation.redistribution.proposals.find((p) => p.id === p1.id)?.status).toBe('approved');
    const facAProc = restored.evaluation.procurement.recommendations.find((r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X');
    expect(facAProc?.recommendedOrderUnits).toBe(0);
  });

  it('keeps received transfer batch provenance and expiry reflected in batch inventory after reload', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const medXProposal = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    const app = applyTransferAction(initial.scenario, initial.redistribution.proposals, medXProposal.id, 'approve');
    if (!app.ok) return;
    const rec = applyTransferAction(app.evaluation.scenario, app.proposals, medXProposal.id, 'receive');
    expect(rec.ok).toBe(true);
    if (!rec.ok) return;

    saveSimulationState('benchmark', rec.evaluation.scenario, rec.proposals);
    const loaded = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(loaded.recoveredFromError).toBe(false);
    expect(loaded.scenario.version).toBe(2);
    expect(loaded.proposalOverrides).toEqual([]);

    const restored = restoreScenarioWithOverrides(loaded.scenario, loaded.proposalOverrides, DEFAULT_SUPPLY_POLICY);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;
    const facAInv = restored.evaluation.scenario.inventory.find((r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X')!;
    expect(facAInv.batches).toContainEqual({
      id: 'BCH-B-X01',
      medicineId: 'MED-X',
      quantityUnits: 15,
      expiryDate: '2026-02-02',
    });
    const facAStockout = restored.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')!;
    expect(facAStockout.usableStockUnits).toBe(20);
  });

  it('rejects corrupt JSON, older v1 schemas, illegal override fields/statuses, duplicate IDs, and stale versions', () => {
    window.localStorage.setItem('medflow:simulation:v2:benchmark', '{corrupt-json');
    const fromCorrupt = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(fromCorrupt.recoveredFromError).toBe(true);
    expect(fromCorrupt.recoveryReason).toMatch(/Corrupt saved simulation JSON/i);

    // Older v1 schema under legacy key is cleared cleanly without silent reinterpretation
    window.localStorage.setItem('medflow:simulation:v1:benchmark', JSON.stringify({ schemaVersion: 1, scenarioId: 'benchmark' }));
    const fromLegacyKey = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(fromLegacyKey.recoveredFromError).toBe(true);
    expect(fromLegacyKey.recoveryReason).toMatch(/Older v1 simulation storage schema/i);

    // Older schemaVersion: 1 inside v2 key or injected legacy proposals[] field rejected
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({ schemaVersion: 1, scenarioId: 'benchmark', scenario: BENCHMARK_SCENARIO, proposalOverrides: [] }),
    );
    expect(loadSimulationState('benchmark', BENCHMARK_SCENARIO).recoveredFromError).toBe(true);

    // Tampered full proposal object attempting to inject fabricated batch/quantity is rejected
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({
        schemaVersion: 2,
        scenarioId: 'benchmark',
        scenario: BENCHMARK_SCENARIO,
        proposalOverrides: [],
        proposals: [{ id: 'XFER-fake', transferUnits: 999 }],
      }),
    );
    expect(loadSimulationState('benchmark', BENCHMARK_SCENARIO).recoveredFromError).toBe(true);

    // Duplicate override IDs rejected
    const p1Id = 'XFER-benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01';
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({
        schemaVersion: 2,
        scenarioId: 'benchmark',
        scenario: BENCHMARK_SCENARIO,
        proposalOverrides: [
          { id: p1Id, status: 'approved', scenarioVersion: 1 },
          { id: p1Id, status: 'dispatched', scenarioVersion: 1 },
        ],
      }),
    );
    expect(loadSimulationState('benchmark', BENCHMARK_SCENARIO).recoveredFromError).toBe(true);

    // Illegal status override ('received' / 'stale') rejected
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({
        schemaVersion: 2,
        scenarioId: 'benchmark',
        scenario: BENCHMARK_SCENARIO,
        proposalOverrides: [{ id: p1Id, status: 'received', scenarioVersion: 1 }],
      }),
    );
    expect(loadSimulationState('benchmark', BENCHMARK_SCENARIO).recoveredFromError).toBe(true);

    // Stale scenarioVersion rejected
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({
        schemaVersion: 2,
        scenarioId: 'benchmark',
        scenario: BENCHMARK_SCENARIO,
        proposalOverrides: [{ id: p1Id, status: 'approved', scenarioVersion: 99 }],
      }),
    );
    expect(loadSimulationState('benchmark', BENCHMARK_SCENARIO).recoveredFromError).toBe(true);

    // Tampered batch expiry or tampered scenario batch quantity rejected
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({
        schemaVersion: 2,
        scenarioId: 'benchmark',
        scenario: {
          ...BENCHMARK_SCENARIO,
          inventory: [
            {
              ...BENCHMARK_SCENARIO.inventory[0]!,
              batches: [{ id: 'BCH-A-X01', medicineId: 'MED-X', quantityUnits: -5, expiryDate: 'bad-date' }],
            },
            ...BENCHMARK_SCENARIO.inventory.slice(1),
          ],
        },
        proposalOverrides: [],
      }),
    );
    expect(loadSimulationState('benchmark', BENCHMARK_SCENARIO).recoveredFromError).toBe(true);

    clearSimulationState('benchmark');
  });

  it('rejects unknown proposal IDs and tampered batch IDs during deterministic restoration, and prevents multi-proposal batch or reserve breaches', () => {
    const unknownRestore = restoreScenarioWithOverrides(BENCHMARK_SCENARIO, [
      { id: 'XFER-nonexistent-batch', status: 'approved', scenarioVersion: 1 },
    ]);
    expect(unknownRestore.ok).toBe(false);

    // If persisted scenario batch ID was tampered, old override no longer matches regenerated proposal -> rejected cleanly
    const tamperedBatchScenario: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
        rec.facilityId === 'FAC-B' && rec.medicineId === 'MED-X'
          ? {
              ...rec,
              batches: rec.batches.map((b) => (b.id === 'BCH-B-X01' ? { ...b, id: 'BCH-TAMPERED' } : b)),
            }
          : rec,
      ),
    };
    const tamperedRestore = restoreScenarioWithOverrides(tamperedBatchScenario, [
      { id: 'XFER-benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01', status: 'approved', scenarioVersion: 1 },
    ]);
    expect(tamperedRestore.ok).toBe(false);

    // Multiple proposals sharing a donor batch & reserve (FAC-A MED-Y -> FAC-B & FAC-C): valid regenerated pair passes and conserves reserve/batch
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const yToB = initial.redistribution.proposals.find((p) => p.targetFacilityId === 'FAC-B' && p.medicineId === 'MED-Y')!;
    const yToC = initial.redistribution.proposals.find((p) => p.targetFacilityId === 'FAC-C' && p.medicineId === 'MED-Y')!;
    const validMulti = restoreScenarioWithOverrides(BENCHMARK_SCENARIO, [
      { id: yToB.id, status: 'approved', scenarioVersion: 1 },
      { id: yToC.id, status: 'approved', scenarioVersion: 1 },
    ]);
    expect(validMulti.ok).toBe(true);

    // Shrinking batch BCH-A-Y01 below combined 51u while holding both old IDs fails restoration (over-allocation/unknown ID blocked)
    const shrunkBatchScenario: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
        rec.facilityId === 'FAC-A' && rec.medicineId === 'MED-Y'
          ? {
              ...rec,
              batches: [{ id: 'BCH-A-Y01', medicineId: 'MED-Y', quantityUnits: 29, expiryDate: '2026-02-04' }],
            }
          : rec,
      ),
    };
    const blockedOverAlloc = restoreScenarioWithOverrides(shrunkBatchScenario, [
      { id: yToB.id, status: 'approved', scenarioVersion: 1 },
      { id: yToC.id, status: 'approved', scenarioVersion: 1 },
    ]);
    expect(blockedOverAlloc.ok).toBe(false);
  });

  it('persists dispatched inTransitTransfers across save/reload without duplicating received or deducting donor twice', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const p1 = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    const p2 = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-A' && p.targetFacilityId === 'FAC-B' && p.medicineId === 'MED-Y',
    )!;

    const app1 = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'approve');
    if (!app1.ok) return;
    const disp1 = applyTransferAction(app1.evaluation.scenario, app1.proposals, p1.id, 'dispatch');
    if (!disp1.ok) return;
    const app2 = applyTransferAction(disp1.evaluation.scenario, disp1.proposals, p2.id, 'approve');
    if (!app2.ok) return;

    const saved = saveSimulationState('benchmark', app2.evaluation.scenario, app2.proposals);
    expect(saved.ok).toBe(true);

    const loaded = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(loaded.recoveredFromError).toBe(false);
    expect(loaded.scenario.inTransitTransfers).toHaveLength(1);

    const restored = restoreScenarioWithOverrides(loaded.scenario, loaded.proposalOverrides, DEFAULT_SUPPLY_POLICY);
    expect(restored.ok).toBe(true);
    if (!restored.ok) return;

    // Dispatched P1 and approved P2 are both faithfully preserved, donor FAC-B usable stock stays 85 (not double-deducted)
    expect(restored.evaluation.redistribution.proposals.find((p) => p.id === p1.id)?.status).toBe('dispatched');
    expect(restored.evaluation.redistribution.proposals.find((p) => p.id === p2.id)?.status).toBe('approved');
    expect(
      restored.evaluation.stockouts.find((s) => s.facilityId === 'FAC-B' && s.medicineId === 'MED-X')?.usableStockUnits,
    ).toBe(85);

    // Rejects tampered negative/unknown inTransitTransfers payload on load
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({
        schemaVersion: 2,
        scenarioId: 'benchmark',
        scenario: {
          ...loaded.scenario,
          inTransitTransfers: [
            {
              ...loaded.scenario.inTransitTransfers![0],
              transferUnits: -5,
            },
          ],
        },
        proposalOverrides: [],
      }),
    );
    expect(loadSimulationState('benchmark', BENCHMARK_SCENARIO).recoveredFromError).toBe(true);
  });
});
