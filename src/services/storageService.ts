import type { ScenarioDataset } from '@shared/contracts/domain';
import type { TransferProposal } from '@shared/contracts/redistribution';
import {
  type PersistedProposalOverride,
  type PersistedSimulationPayload,
  validatePersistedSimulation,
} from '@/lib/validation/persistedStateValidator';

export type ScenarioId = 'benchmark' | 'regional';

const ACTIVE_SCENARIO_KEY = 'medflow:activeScenario:v2';
const LEGACY_ACTIVE_SCENARIO_KEY = 'medflow:activeScenario:v1';
const STORAGE_KEY_PREFIX = 'medflow:simulation:v2:';
const LEGACY_STORAGE_KEY_PREFIX = 'medflow:simulation:v1:';

export interface LoadedSimulationState {
  readonly scenario: ScenarioDataset;
  readonly proposalOverrides: readonly PersistedProposalOverride[];
  readonly recoveredFromError: boolean;
  readonly recoveryReason: string | null;
}

export interface SaveSimulationResult {
  readonly ok: boolean;
}

function getStorage(): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadActiveScenarioId(fallback: ScenarioId = 'benchmark'): ScenarioId {
  const storage = getStorage();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(ACTIVE_SCENARIO_KEY);
    if (raw === 'benchmark' || raw === 'regional') return raw;
    // Do not silently inherit incompatible v1 state; clear legacy marker on upgrade.
    if (storage.getItem(LEGACY_ACTIVE_SCENARIO_KEY) !== null) {
      storage.removeItem(LEGACY_ACTIVE_SCENARIO_KEY);
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function saveActiveScenarioId(scenarioId: ScenarioId): boolean {
  const storage = getStorage();
  if (!storage) return false;
  try {
    storage.setItem(ACTIVE_SCENARIO_KEY, scenarioId);
    return true;
  } catch {
    return false;
  }
}

export function extractProposalOverrides(
  scenarioVersion: number,
  proposals: readonly TransferProposal[],
): readonly PersistedProposalOverride[] {
  return proposals
    .filter(
      (p): p is TransferProposal & { readonly status: 'approved' | 'dispatched' | 'rejected' } =>
        p.scenarioVersion === scenarioVersion &&
        (p.status === 'approved' || p.status === 'dispatched' || p.status === 'rejected'),
    )
    .map((p) => ({
      id: p.id,
      status: p.status,
      scenarioVersion: p.scenarioVersion,
    }));
}

export function loadSimulationState(
  scenarioId: ScenarioId,
  fallbackScenario: ScenarioDataset,
): LoadedSimulationState {
  const storage = getStorage();
  if (!storage) {
    return { scenario: fallbackScenario, proposalOverrides: [], recoveredFromError: false, recoveryReason: null };
  }

  const key = `${STORAGE_KEY_PREFIX}${scenarioId}`;
  const legacyKey = `${LEGACY_STORAGE_KEY_PREFIX}${scenarioId}`;
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
    if (raw === null && storage.getItem(legacyKey) !== null) {
      storage.removeItem(legacyKey);
      return {
        scenario: fallbackScenario,
        proposalOverrides: [],
        recoveredFromError: true,
        recoveryReason: 'Older v1 simulation storage schema was cleared and safely reset to the bundled default.',
      };
    }
  } catch {
    return {
      scenario: fallbackScenario,
      proposalOverrides: [],
      recoveredFromError: true,
      recoveryReason: 'Browser storage was inaccessible; loaded the bundled default scenario.',
    };
  }

  if (raw === null) {
    return { scenario: fallbackScenario, proposalOverrides: [], recoveredFromError: false, recoveryReason: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearSimulationState(scenarioId);
    return {
      scenario: fallbackScenario,
      proposalOverrides: [],
      recoveredFromError: true,
      recoveryReason: 'Corrupt saved simulation JSON was detected, cleared, and recovered to the bundled default.',
    };
  }

  const validated = validatePersistedSimulation(parsed, scenarioId);
  if (!validated.ok) {
    clearSimulationState(scenarioId);
    return {
      scenario: fallbackScenario,
      proposalOverrides: [],
      recoveredFromError: true,
      recoveryReason:
        validated.issues[0]?.path === 'storage.schemaVersion'
          ? 'Incompatible or older saved simulation schema was cleared and reset to the bundled default.'
          : 'Invalid or incompatible saved simulation state was cleared and reset to the bundled default.',
    };
  }

  return {
    scenario: validated.value.scenario,
    proposalOverrides: validated.value.proposalOverrides,
    recoveredFromError: false,
    recoveryReason: null,
  };
}

export function saveSimulationState(
  scenarioId: ScenarioId,
  scenario: ScenarioDataset,
  proposals: readonly TransferProposal[],
): SaveSimulationResult {
  const storage = getStorage();
  if (!storage) return { ok: false };
  const payload: PersistedSimulationPayload = {
    schemaVersion: 2,
    scenarioId,
    scenario,
    proposalOverrides: extractProposalOverrides(scenario.version, proposals),
  };
  try {
    storage.setItem(`${STORAGE_KEY_PREFIX}${scenarioId}`, JSON.stringify(payload));
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export function clearSimulationState(scenarioId: ScenarioId): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${STORAGE_KEY_PREFIX}${scenarioId}`);
    storage.removeItem(`${LEGACY_STORAGE_KEY_PREFIX}${scenarioId}`);
  } catch {
    // Ignore storage errors on clear
  }
}
