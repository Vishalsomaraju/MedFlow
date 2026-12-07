import type { ScenarioDataset, TransferStatus, ValidationIssue, ValidationResult } from '@shared/contracts/domain';
import { isPlainRecord, readBoundedString, readInteger } from '@/lib/validation/primitives';
import { validateScenarioDataset } from '@/lib/validation/scenarioValidator';

export type PersistedOverrideStatus = Extract<TransferStatus, 'approved' | 'dispatched' | 'rejected'>;

export interface PersistedProposalOverride {
  readonly id: string;
  readonly status: PersistedOverrideStatus;
  readonly scenarioVersion: number;
}

export interface PersistedSimulationPayload {
  readonly schemaVersion: 2;
  readonly scenarioId: string;
  readonly scenario: ScenarioDataset;
  readonly proposalOverrides: readonly PersistedProposalOverride[];
}

const VALID_OVERRIDE_STATUSES = new Set<PersistedOverrideStatus>([
  'approved',
  'dispatched',
  'rejected',
]);
const ALLOWED_TOP_KEYS = new Set(['schemaVersion', 'scenarioId', 'scenario', 'proposalOverrides']);
const ALLOWED_OVERRIDE_KEYS = new Set(['id', 'status', 'scenarioVersion']);

function validateOverrideItem(
  raw: unknown,
  expectedScenarioVersion: number,
  seenIds: Set<string>,
  idx: number,
  issues: ValidationIssue[],
): PersistedProposalOverride | null {
  const path = `storage.proposalOverrides[${idx}]`;
  if (!isPlainRecord(raw)) {
    issues.push({ path, message: 'Override entry must be an object' });
    return null;
  }
  for (const key of Object.keys(raw)) {
    if (!ALLOWED_OVERRIDE_KEYS.has(key)) {
      issues.push({ path: `${path}.${key}`, message: `Unknown field '${key}' is not permitted` });
    }
  }
  const id = readBoundedString(raw, 'id', `${path}.id`, 160, issues);
  const statusRaw = raw['status'];
  if (typeof statusRaw !== 'string' || !VALID_OVERRIDE_STATUSES.has(statusRaw as PersistedOverrideStatus)) {
    issues.push({ path: `${path}.status`, message: "must be 'approved', 'dispatched', or 'rejected'" });
  }
  const scenarioVersion = readInteger(raw, 'scenarioVersion', `${path}.scenarioVersion`, 0, 1_000_000, issues);
  if (scenarioVersion !== null && scenarioVersion !== expectedScenarioVersion) {
    issues.push({ path: `${path}.scenarioVersion`, message: `Stale override version (expected ${expectedScenarioVersion})` });
  }
  if (id !== null) {
    if (seenIds.has(id)) {
      issues.push({ path: `${path}.id`, message: `Duplicate override proposal id '${id}'` });
    }
    seenIds.add(id);
  }
  if (
    id === null ||
    typeof statusRaw !== 'string' ||
    !VALID_OVERRIDE_STATUSES.has(statusRaw as PersistedOverrideStatus) ||
    scenarioVersion === null ||
    scenarioVersion !== expectedScenarioVersion
  ) {
    return null;
  }
  return {
    id,
    status: statusRaw as PersistedOverrideStatus,
    scenarioVersion,
  };
}

export function validatePersistedSimulation(
  input: unknown,
  expectedScenarioId: string,
): ValidationResult<PersistedSimulationPayload> {
  if (!isPlainRecord(input)) {
    return { ok: false, issues: [{ path: 'storage', message: 'Persisted payload must be an object' }] };
  }
  const issues: ValidationIssue[] = [];
  for (const key of Object.keys(input)) {
    if (!ALLOWED_TOP_KEYS.has(key)) {
      issues.push({ path: `storage.${key}`, message: `Unknown field '${key}' is not permitted` });
    }
  }
  const schemaVersion = readInteger(input, 'schemaVersion', 'storage.schemaVersion', 2, 2, issues);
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

  const overrides: PersistedProposalOverride[] = [];
  const rawOverrides = input['proposalOverrides'];
  if (!Array.isArray(rawOverrides) || rawOverrides.length > 200) {
    issues.push({ path: 'storage.proposalOverrides', message: 'proposalOverrides must be a bounded array' });
  } else if (scenarioCheck.ok) {
    const seenIds = new Set<string>();
    for (let i = 0; i < rawOverrides.length; i += 1) {
      const parsed = validateOverrideItem(
        rawOverrides[i],
        scenarioCheck.value.version,
        seenIds,
        i,
        issues,
      );
      if (parsed) overrides.push(parsed);
    }
  }

  if (issues.length > 0 || schemaVersion !== 2 || !scenarioCheck.ok || !Array.isArray(rawOverrides)) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      schemaVersion: 2,
      scenarioId: expectedScenarioId,
      scenario: scenarioCheck.value,
      proposalOverrides: overrides,
    },
  };
}
