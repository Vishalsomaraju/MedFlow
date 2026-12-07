import type { ScenarioDataset, TransferStatus, ValidationResult } from '@shared/contracts/domain';
import type { TransferCapReason, TransferProposal } from '@shared/contracts/redistribution';
import { isValidIsoDate } from '@/lib/compute/assertions';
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
const VALID_CAP_REASONS = new Set<TransferCapReason>([
  'recipient_gap',
  'donor_surplus',
  'batch_quantity',
  'route_capacity',
]);

function isNonEmptyString(val: unknown, maxLen: number): val is string {
  return typeof val === 'string' && val.trim().length > 0 && val.length <= maxLen;
}

function isNonNegativeInt(val: unknown): val is number {
  return typeof val === 'number' && Number.isInteger(val) && val >= 0;
}

function isFiniteNonNeg(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val) && val >= 0;
}

function isFiniteNumber(val: unknown): val is number {
  return typeof val === 'number' && Number.isFinite(val);
}

function isValidPersistedProposal(
  raw: unknown,
  expectedScenarioId: string,
  scenario: ScenarioDataset | null,
): raw is TransferProposal {
  if (!isPlainRecord(raw)) return false;
  if (!isNonEmptyString(raw['id'], 160)) return false;
  if (raw['scenarioId'] !== expectedScenarioId) return false;
  if (!isNonNegativeInt(raw['scenarioVersion'])) return false;

  const status = raw['status'];
  if (typeof status !== 'string' || !VALID_STATUSES.has(status as TransferStatus)) return false;

  const cappedBy = raw['cappedBy'];
  if (typeof cappedBy !== 'string' || !VALID_CAP_REASONS.has(cappedBy as TransferCapReason)) return false;

  const src = raw['sourceFacilityId'];
  const dst = raw['targetFacilityId'];
  const med = raw['medicineId'];
  const batchId = raw['batchId'];
  const batchExpiryDate = raw['batchExpiryDate'];
  const expectedReadyDate = raw['expectedReadyDate'];
  if (
    !isNonEmptyString(src, 40) ||
    !isNonEmptyString(dst, 40) ||
    src === dst ||
    !isNonEmptyString(med, 40) ||
    !isNonEmptyString(batchId, 60) ||
    !isNonEmptyString(raw['unit'], 40) ||
    typeof batchExpiryDate !== 'string' ||
    !isValidIsoDate(batchExpiryDate) ||
    typeof expectedReadyDate !== 'string' ||
    !isValidIsoDate(expectedReadyDate) ||
    raw['currency'] !== 'USD'
  ) {
    return false;
  }

  if (scenario) {
    const hasSrc = scenario.facilities.some((f) => f.id === src);
    const hasDst = scenario.facilities.some((f) => f.id === dst);
    const hasMed = scenario.medicines.some((m) => m.id === med);
    if (!hasSrc || !hasDst || !hasMed) return false;
  }

  const intFields = [
    raw['transferUnits'],
    raw['donorStockBeforeUnits'],
    raw['donorStockAfterUnits'],
    raw['donorProtectedReserveUnits'],
    raw['recipientStockBeforeUnits'],
    raw['recipientStockAfterUnits'],
    raw['routeMaxCapacityUnits'],
    raw['routeRemainingCapacityBefore'],
    raw['routeRemainingCapacityAfter'],
    raw['wastagePreventedUnits'],
  ];
  if (!isNonNegativeInt(raw['transferUnits']) || (raw['transferUnits'] as number) <= 0) return false;
  if (!intFields.every(isNonNegativeInt)) return false;

  const nullableCoverOk =
    (raw['donorDaysOfCoverBefore'] === null || isFiniteNonNeg(raw['donorDaysOfCoverBefore'])) &&
    (raw['donorDaysOfCoverAfter'] === null || isFiniteNonNeg(raw['donorDaysOfCoverAfter']));
  if (!nullableCoverOk) return false;

  const finiteFields = [
    raw['batchDaysUntilExpiry'],
    raw['recipientDaysOfCoverBefore'],
    raw['recipientDaysOfCoverAfter'],
    raw['transitHours'],
    raw['handlingBufferHours'],
    raw['effectiveDeliveryDays'],
    raw['arrivalMarginBeforeStockoutDays'],
    raw['expiryRemainingDaysAfterHandling'],
    raw['transferCost'],
    raw['feasibilityScore'],
  ];
  if (!finiteFields.every(isFiniteNumber)) return false;

  if (typeof raw['coldChainRequired'] !== 'boolean' || typeof raw['coldChainCompatible'] !== 'boolean') {
    return false;
  }

  const reasons = raw['eligibilityReasonCodes'];
  if (!Array.isArray(reasons) || reasons.length === 0 || reasons.length > 20 || !reasons.every((r) => isNonEmptyString(r, 80))) {
    return false;
  }

  const sb = raw['scoreBreakdown'];
  if (
    !isPlainRecord(sb) ||
    !isFiniteNumber(sb['totalScore']) ||
    !isFiniteNumber(sb['urgencyScore']) ||
    !isFiniteNumber(sb['expiryPreventionScore']) ||
    !isFiniteNumber(sb['shelfLifeScore']) ||
    !isFiniteNumber(sb['transitPenalty'])
  ) {
    return false;
  }

  return true;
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

  const validScenario = scenarioCheck.ok ? scenarioCheck.value : null;
  const validProposals: TransferProposal[] = [];
  const rawProposals = input['proposals'];
  if (!Array.isArray(rawProposals) || rawProposals.length > 200) {
    issues.push({ path: 'storage.proposals', message: 'Proposals must be a bounded array' });
  } else {
    for (let i = 0; i < rawProposals.length; i += 1) {
      const item = rawProposals[i];
      if (!isValidPersistedProposal(item, expectedScenarioId, validScenario)) {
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
