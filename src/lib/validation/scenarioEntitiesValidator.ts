import type {
  Facility,
  Medicine,
  StorageRequirement,
  TransportRoute,
  ValidationIssue,
} from '@shared/contracts/domain';
import {
  isPlainRecord,
  pushIssue,
  readBoolean,
  readBoundedString,
  readFiniteNumber,
  readInteger,
} from './primitives';

const MAX_FACILITIES = 50;
const MAX_MEDICINES = 100;
const MAX_ROUTES = 500;

function readOptionalCoord(
  obj: Record<string, unknown>,
  key: 'x' | 'y',
  path: string,
  issues: ValidationIssue[],
): number | undefined {
  if (obj[key] === undefined) return undefined;
  return readFiniteNumber(obj, key, path, 0, 2000, true, issues) ?? undefined;
}

export function validateFacilities(
  raw: unknown,
  issues: ValidationIssue[],
): readonly Facility[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_FACILITIES) {
    pushIssue(issues, 'facilities', `must be an array with 1..${MAX_FACILITIES} items`);
    return null;
  }
  const seen = new Set<string>();
  const facilities: Facility[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    const p = `facilities[${i}]`;
    if (!isPlainRecord(item)) {
      pushIssue(issues, p, 'must be an object');
      continue;
    }
    const id = readBoundedString(item, 'id', `${p}.id`, 40, issues);
    const name = readBoundedString(item, 'name', `${p}.name`, 120, issues);
    const region = readBoundedString(item, 'region', `${p}.region`, 80, issues);
    const hasColdChain = readBoolean(item, 'hasColdChain', `${p}.hasColdChain`, issues);
    const x = readOptionalCoord(item, 'x', `${p}.x`, issues);
    const y = readOptionalCoord(item, 'y', `${p}.y`, issues);
    if (id !== null) {
      if (seen.has(id)) pushIssue(issues, `${p}.id`, `duplicate facility id '${id}'`);
      seen.add(id);
    }
    if (id !== null && name !== null && region !== null && hasColdChain !== null) {
      facilities.push({ id, name, region, hasColdChain, ...(x !== undefined ? { x } : {}), ...(y !== undefined ? { y } : {}) });
    }
  }
  return facilities;
}

function readStorageRequirement(
  obj: Record<string, unknown>,
  path: string,
  issues: ValidationIssue[],
): StorageRequirement | null {
  const raw = obj['storageRequirement'];
  if (raw !== 'ambient' && raw !== 'refrigerated') {
    pushIssue(issues, path, "must be 'ambient' or 'refrigerated'");
    return null;
  }
  return raw;
}

export function validateMedicines(
  raw: unknown,
  issues: ValidationIssue[],
): readonly Medicine[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_MEDICINES) {
    pushIssue(issues, 'medicines', `must be an array with 1..${MAX_MEDICINES} items`);
    return null;
  }
  const seen = new Set<string>();
  const medicines: Medicine[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    const p = `medicines[${i}]`;
    if (!isPlainRecord(item)) {
      pushIssue(issues, p, 'must be an object');
      continue;
    }
    const id = readBoundedString(item, 'id', `${p}.id`, 40, issues);
    const name = readBoundedString(item, 'name', `${p}.name`, 120, issues);
    const strength = readBoundedString(item, 'strength', `${p}.strength`, 60, issues);
    const dosageForm = readBoundedString(item, 'dosageForm', `${p}.dosageForm`, 60, issues);
    const unit = readBoundedString(item, 'unit', `${p}.unit`, 40, issues);
    const storageRequirement = readStorageRequirement(item, `${p}.storageRequirement`, issues);
    const leadTimeDays = readFiniteNumber(item, 'leadTimeDays', `${p}.leadTimeDays`, 0, 365, false, issues);
    const unitCost = readFiniteNumber(item, 'unitCost', `${p}.unitCost`, 0, 1_000_000, true, issues);
    if (id !== null) {
      if (seen.has(id)) pushIssue(issues, `${p}.id`, `duplicate medicine id '${id}'`);
      seen.add(id);
    }
    if (
      id !== null &&
      name !== null &&
      strength !== null &&
      dosageForm !== null &&
      unit !== null &&
      storageRequirement !== null &&
      leadTimeDays !== null &&
      unitCost !== null
    ) {
      medicines.push({ id, name, strength, dosageForm, unit, storageRequirement, leadTimeDays, unitCost });
    }
  }
  return medicines;
}

export function validateRoutes(
  raw: unknown,
  facilityIds: ReadonlySet<string>,
  issues: ValidationIssue[],
): readonly TransportRoute[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_ROUTES) {
    pushIssue(issues, 'routes', `must be an array with 0..${MAX_ROUTES} items`);
    return null;
  }
  const seenRoutes = new Set<string>();
  const routes: TransportRoute[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    const p = `routes[${i}]`;
    if (!isPlainRecord(item)) {
      pushIssue(issues, p, 'must be an object');
      continue;
    }
    const fromFacilityId = readBoundedString(item, 'fromFacilityId', `${p}.fromFacilityId`, 40, issues);
    const toFacilityId = readBoundedString(item, 'toFacilityId', `${p}.toFacilityId`, 40, issues);
    const transitHours = readFiniteNumber(item, 'transitHours', `${p}.transitHours`, 0, 720, false, issues);
    const maxCapacityUnits = readInteger(item, 'maxCapacityUnits', `${p}.maxCapacityUnits`, 0, 1_000_000, issues);
    const supportsColdChain = readBoolean(item, 'supportsColdChain', `${p}.supportsColdChain`, issues);
    const transferCost = readFiniteNumber(item, 'transferCost', `${p}.transferCost`, 0, 1_000_000, true, issues);

    if (fromFacilityId !== null && !facilityIds.has(fromFacilityId)) {
      pushIssue(issues, `${p}.fromFacilityId`, `unknown facility '${fromFacilityId}'`);
    }
    if (toFacilityId !== null && !facilityIds.has(toFacilityId)) {
      pushIssue(issues, `${p}.toFacilityId`, `unknown facility '${toFacilityId}'`);
    }
    if (fromFacilityId !== null && toFacilityId !== null) {
      if (fromFacilityId === toFacilityId) {
        pushIssue(issues, p, 'route source and destination must differ');
      }
      const key = `${fromFacilityId}->${toFacilityId}`;
      if (seenRoutes.has(key)) {
        pushIssue(issues, p, `duplicate route '${key}'`);
      }
      seenRoutes.add(key);
    }
    if (
      fromFacilityId !== null &&
      toFacilityId !== null &&
      transitHours !== null &&
      maxCapacityUnits !== null &&
      supportsColdChain !== null &&
      transferCost !== null
    ) {
      routes.push({ fromFacilityId, toFacilityId, transitHours, maxCapacityUnits, supportsColdChain, transferCost });
    }
  }
  return routes;
}
