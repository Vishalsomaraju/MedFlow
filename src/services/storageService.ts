import type { ScenarioDataset } from '@shared/contracts/domain';
import type { TransferProposal } from '@shared/contracts/redistribution';
import {
  type PersistedSimulationPayload,
  validatePersistedSimulation,
} from '@/lib/validation/persistedStateValidator';

export type ScenarioId = 'benchmark' | 'regional';

const ACTIVE_SCENARIO_KEY = 'medflow:activeScenario:v1';
const STORAGE_KEY_PREFIX = 'medflow:simulation:v1:';

export interface LoadedSimulationState {
  readonly scenario: ScenarioDataset;
  readonly carriedProposals: readonly TransferProposal[];
  readonly recoveredFromError: boolean;
  readonly recoveryReason: string | null;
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
    return raw === 'benchmark' || raw === 'regional' ? raw : fallback;
  } catch {
    return fallback;
  }
}

export function saveActiveScenarioId(scenarioId: ScenarioId): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(ACTIVE_SCENARIO_KEY, scenarioId);
  } catch {
    // Ignore storage quota errors in constrained environments
  }
}

export function loadSimulationState(
  scenarioId: ScenarioId,
  fallbackScenario: ScenarioDataset,
): LoadedSimulationState {
  const storage = getStorage();
  if (!storage) {
    return { scenario: fallbackScenario, carriedProposals: [], recoveredFromError: false, recoveryReason: null };
  }

  const key = `${STORAGE_KEY_PREFIX}${scenarioId}`;
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch {
    return {
      scenario: fallbackScenario,
      carriedProposals: [],
      recoveredFromError: true,
      recoveryReason: 'Browser storage was inaccessible; loaded the bundled default scenario.',
    };
  }

  if (raw === null) {
    return { scenario: fallbackScenario, carriedProposals: [], recoveredFromError: false, recoveryReason: null };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    clearSimulationState(scenarioId);
    return {
      scenario: fallbackScenario,
      carriedProposals: [],
      recoveredFromError: true,
      recoveryReason: 'Corrupt saved simulation JSON was detected, cleared, and recovered to the bundled default.',
    };
  }

  const validated = validatePersistedSimulation(parsed, scenarioId);
  if (!validated.ok) {
    clearSimulationState(scenarioId);
    return {
      scenario: fallbackScenario,
      carriedProposals: [],
      recoveredFromError: true,
      recoveryReason: 'Invalid or incompatible saved simulation state was cleared and reset to the bundled default.',
    };
  }

  return {
    scenario: validated.value.scenario,
    carriedProposals: validated.value.proposals,
    recoveredFromError: false,
    recoveryReason: null,
  };
}

export function saveSimulationState(
  scenarioId: ScenarioId,
  scenario: ScenarioDataset,
  proposals: readonly TransferProposal[],
): void {
  const storage = getStorage();
  if (!storage) return;
  const payload: PersistedSimulationPayload = {
    schemaVersion: 1,
    scenarioId,
    scenario,
    proposals,
  };
  try {
    storage.setItem(`${STORAGE_KEY_PREFIX}${scenarioId}`, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearSimulationState(scenarioId: ScenarioId): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(`${STORAGE_KEY_PREFIX}${scenarioId}`);
  } catch {
    // Ignore storage errors
  }
}
