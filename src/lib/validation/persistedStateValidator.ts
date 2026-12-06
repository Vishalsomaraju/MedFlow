import type { ScenarioDataset, TransferStatus, ValidationResult } from '@shared/contracts/domain';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { isPlainRecord, readBoundedString, readInteger } from '@/lib/validation/primitives';
import { validateScenarioDataset } from '@/lib/validation/scenarioValidator';

export interface PersistedSimulationPayload {
  readonly schemaVersion: 1;
  readonly scenarioId: string;
  readonly scenario: ScenarioDataset;
  readonly proposals: readonly TransferProposal[];
}

const VALID_STATUSES = new Set<TransferStatus>([
  'proposed',
  'approved',
  'dispatched',
  'received',
  'rejected',
  'stale',
]);

function isValidPersistedProposal(raw: unknown, expectedScenarioId: string): raw is TransferProposal {
  if (!isPlainRecord(raw)) return false;
  const id = typeof raw['id'] === 'string' && raw['id'].length > 0 && raw['id'].length <= 160;
  const scenarioId = raw['scenarioId'] === expectedScenarioId;
  const versionOk = typeof raw['scenarioVersion'] === 'number' && Number.isInteger(raw['scenarioVersion']) && raw['scenarioVersion'] >= 0;
  const status = typeof raw['status'] === 'string' && VALID_STATUSES.has(raw['status'] as TransferStatus);
  const units = typeof raw['transferUnits'] === 'number' && Number.isInteger(raw['transferUnits']) && raw['transferUnits'] > 0;
  const srcOk = typeof raw['sourceFacilityId'] === 'string' && raw['sourceFacilityId'].length > 0;
  const dstOk = typeof raw['targetFacilityId'] === 'string' && raw['targetFacilityId'].length > 0;
  const medOk = typeof raw['medicineId'] === 'string' && raw['medicineId'].length > 0;
  const batchOk = typeof raw['batchId'] === 'string' && raw['batchId'].length > 0;
  const expOk = typeof raw['batchExpiryDate'] === 'string' && raw['batchExpiryDate'].length > 0;
  return id && scenarioId && versionOk && status && units && srcOk && dstOk && medOk && batchOk && expOk;
}

export function validatePersistedSimulation(
  input: unknown,
  expectedScenarioId: string,
): ValidationResult<PersistedSimulationPayload> {
  if (!isPlainRecord(input)) {
    return { ok: false, issues: [{ path: 'storage', message: 'Persisted payload must be an object' }] };
  }
  const issues: { path: string; message: string }[] = [];
  const schemaVersion = readInteger(input, 'schemaVersion', 'storage.schemaVersion', 1, 1, issues);
  const scenarioId = readBoundedString(input, 'scenarioId', 'storage.scenarioId', 60, issues);
  if (scenarioId !== null && scenarioId !== expectedScenarioId) {
    issues.push({ path: 'storage.scenarioId', message: `Expected '${expectedScenarioId}'` });
  }

  const scenarioCheck = validateScenarioDataset(input['scenario']);
  if (!scenarioCheck.ok) {
    issues.push(...scenarioCheck.issues);
  } else if (scenarioCheck.value.id !== expectedScenarioId) {
    issues.push({ path: 'storage.scenario.id', message: `Expected '${expectedScenarioId}'` });
  }

  const validProposals: TransferProposal[] = [];
  const rawProposals = input['proposals'];
  if (!Array.isArray(rawProposals) || rawProposals.length > 200) {
    issues.push({ path: 'storage.proposals', message: 'Proposals must be a bounded array' });
  } else {
    for (let i = 0; i < rawProposals.length; i += 1) {
      const item = rawProposals[i];
      if (!isValidPersistedProposal(item, expectedScenarioId)) {
        issues.push({ path: `storage.proposals[${i}]`, message: 'Invalid persisted proposal item' });
      } else {
        validProposals.push(item);
      }
    }
  }

  if (issues.length > 0 || schemaVersion !== 1 || !scenarioCheck.ok || !Array.isArray(rawProposals)) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      schemaVersion: 1,
      scenarioId: expectedScenarioId,
      scenario: scenarioCheck.value,
      proposals: validProposals,
    },
  };
}
