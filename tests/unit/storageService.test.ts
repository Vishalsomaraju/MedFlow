import { beforeEach, describe, expect, it } from 'vitest';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { recomputeNetworkState } from '@/lib/compute/transferLifecycle';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import {
  clearSimulationState,
  loadSimulationState,
  saveSimulationState,
} from '@/services/storageService';

describe('storageService', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists and reloads valid simulation snapshots under versioned keys', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    saveSimulationState('benchmark', initial.scenario, initial.redistribution.proposals);

    const loaded = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(loaded.recoveredFromError).toBe(false);
    expect(loaded.scenario.id).toBe('benchmark');
    expect(loaded.carriedProposals).toHaveLength(5);
  });

  it('recovers cleanly to bundled scenario on corrupt JSON or invalid schema in localStorage', () => {
    window.localStorage.setItem('medflow:simulation:v1:benchmark', '{corrupt-json');
    const fromCorrupt = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(fromCorrupt.recoveredFromError).toBe(true);
    expect(fromCorrupt.recoveryReason).toMatch(/Corrupt saved simulation JSON/i);
    expect(fromCorrupt.scenario).toEqual(BENCHMARK_SCENARIO);

    window.localStorage.setItem(
      'medflow:simulation:v1:benchmark',
      JSON.stringify({ schemaVersion: 1, scenarioId: 'benchmark', scenario: { id: 'wrong' }, proposals: [] }),
    );
    const fromInvalid = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(fromInvalid.recoveredFromError).toBe(true);
    expect(fromInvalid.scenario).toEqual(BENCHMARK_SCENARIO);

    // Reject incomplete/tampered proposal missing UI/domain fields (e.g. eligibilityReasonCodes / scoreBreakdown)
    window.localStorage.setItem(
      'medflow:simulation:v1:benchmark',
      JSON.stringify({
        schemaVersion: 1,
        scenarioId: 'benchmark',
        scenario: BENCHMARK_SCENARIO,
        proposals: [
          {
            id: 'XFER-tampered',
            scenarioId: 'benchmark',
            scenarioVersion: 1,
            sourceFacilityId: 'FAC-B',
            targetFacilityId: 'FAC-A',
            medicineId: 'MED-X',
            batchId: 'BCH-B-X01',
            batchExpiryDate: '2026-02-02',
            transferUnits: 15,
            status: 'approved',
          },
        ],
      }),
    );
    const fromTamperedProposal = loadSimulationState('benchmark', BENCHMARK_SCENARIO);
    expect(fromTamperedProposal.recoveredFromError).toBe(true);
    expect(fromTamperedProposal.carriedProposals).toEqual([]);

    clearSimulationState('benchmark');
  });
});
