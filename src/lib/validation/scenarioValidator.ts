import type {
  Batch,
  FacilityMedicineInventory,
  IncomingReceipt,
  ScenarioDataset,
  ValidationIssue,
  ValidationResult,
} from '@shared/contracts/domain';
import {
  isPlainRecord,
  pushIssue,
  readBoolean,
  readBoundedString,
  readInteger,
  readIsoDate,
} from './primitives';
import { validateFacilities, validateMedicines, validateRoutes } from './scenarioEntitiesValidator';

const MAX_INVENTORY_RECORDS = 500;
const MAX_BATCHES_PER_RECORD = 100;
const MAX_HISTORY_DAYS = 365;
const MAX_RECEIPTS_PER_RECORD = 100;

function validateBatches(
  raw: unknown,
  medicineId: string,
  facilityBatchIds: Set<string>,
  path: string,
  issues: ValidationIssue[],
): readonly Batch[] {
  if (!Array.isArray(raw) || raw.length > MAX_BATCHES_PER_RECORD) {
    pushIssue(issues, path, `must be an array with 0..${MAX_BATCHES_PER_RECORD} items`);
    return [];
  }
  const batches: Batch[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    const bp = `${path}[${i}]`;
    if (!isPlainRecord(item)) {
      pushIssue(issues, bp, 'must be an object');
      continue;
    }
    const id = readBoundedString(item, 'id', `${bp}.id`, 60, issues);
    const batchMedId = readBoundedString(item, 'medicineId', `${bp}.medicineId`, 40, issues);
    const quantityUnits = readInteger(item, 'quantityUnits', `${bp}.quantityUnits`, 0, 1_000_000, issues);
    const expiryDate = readIsoDate(item, 'expiryDate', `${bp}.expiryDate`, issues);

    if (id !== null) {
      if (facilityBatchIds.has(id)) pushIssue(issues, `${bp}.id`, `duplicate batch id '${id}' in facility`);
      facilityBatchIds.add(id);
    }
    if (batchMedId !== null && batchMedId !== medicineId) {
      pushIssue(issues, `${bp}.medicineId`, `batch medicineId '${batchMedId}' must match '${medicineId}'`);
    }
    if (id !== null && batchMedId !== null && quantityUnits !== null && expiryDate !== null) {
      batches.push({ id, medicineId: batchMedId, quantityUnits, expiryDate });
    }
  }
  return batches;
}

function validateHistory(raw: unknown, path: string, issues: ValidationIssue[]): readonly number[] {
  if (!Array.isArray(raw) || raw.length > MAX_HISTORY_DAYS) {
    pushIssue(issues, path, `must be an array with 0..${MAX_HISTORY_DAYS} numbers`);
    return [];
  }
  const history: number[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const val = raw[i];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100_000) {
      pushIssue(issues, `${path}[${i}]`, 'must be a finite number between 0 and 100000');
      continue;
    }
    history.push(val);
  }
  return history;
}

function validateReceipts(
  raw: unknown,
  medicineId: string,
  facilityReceiptIds: Set<string>,
  path: string,
  issues: ValidationIssue[],
): readonly IncomingReceipt[] {
  if (!Array.isArray(raw) || raw.length > MAX_RECEIPTS_PER_RECORD) {
    pushIssue(issues, path, `must be an array with 0..${MAX_RECEIPTS_PER_RECORD} items`);
    return [];
  }
  const receipts: IncomingReceipt[] = [];
  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    const rp = `${path}[${i}]`;
    if (!isPlainRecord(item)) {
      pushIssue(issues, rp, 'must be an object');
      continue;
    }
    const id = readBoundedString(item, 'id', `${rp}.id`, 60, issues);
    const recMedId = readBoundedString(item, 'medicineId', `${rp}.medicineId`, 40, issues);
    const quantityUnits = readInteger(item, 'quantityUnits', `${rp}.quantityUnits`, 1, 1_000_000, issues);
    const expectedArrivalDate = readIsoDate(item, 'expectedArrivalDate', `${rp}.expectedArrivalDate`, issues);
    const batchId = item['batchId'] !== undefined ? readBoundedString(item, 'batchId', `${rp}.batchId`, 60, issues) : undefined;
    const expiryDate = item['expiryDate'] !== undefined ? readIsoDate(item, 'expiryDate', `${rp}.expiryDate`, issues) : undefined;
    const statusRaw = item['status'];
    if (statusRaw !== 'committed' && statusRaw !== 'planned' && statusRaw !== 'cancelled') {
      pushIssue(issues, `${rp}.status`, "must be 'committed', 'planned', or 'cancelled'");
      continue;
    }
    if (id !== null) {
      if (facilityReceiptIds.has(id)) pushIssue(issues, `${rp}.id`, `duplicate receipt id '${id}' in facility`);
      facilityReceiptIds.add(id);
    }
    if (recMedId !== null && recMedId !== medicineId) {
      pushIssue(issues, `${rp}.medicineId`, `receipt medicineId '${recMedId}' must match '${medicineId}'`);
    }
    if (id !== null && recMedId !== null && quantityUnits !== null && expectedArrivalDate !== null) {
      receipts.push({
        id,
        medicineId: recMedId,
        quantityUnits,
        expectedArrivalDate,
        status: statusRaw,
        ...(batchId ? { batchId } : {}),
        ...(expiryDate ? { expiryDate } : {}),
      });
    }
  }
  return receipts;
}

function validateInventory(
  raw: unknown,
  facilityIds: ReadonlySet<string>,
  medicineIds: ReadonlySet<string>,
  issues: ValidationIssue[],
): readonly FacilityMedicineInventory[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_INVENTORY_RECORDS) {
    pushIssue(issues, 'inventory', `must be an array with 1..${MAX_INVENTORY_RECORDS} items`);
    return [];
  }
  const seenPairs = new Set<string>();
  const batchIdsByFacility = new Map<string, Set<string>>();
  const receiptIdsByFacility = new Map<string, Set<string>>();
  const records: FacilityMedicineInventory[] = [];

  for (let i = 0; i < raw.length; i += 1) {
    const item = raw[i];
    const ip = `inventory[${i}]`;
    if (!isPlainRecord(item)) {
      pushIssue(issues, ip, 'must be an object');
      continue;
    }
    if ('currentStock' in item) {
      pushIssue(issues, `${ip}.currentStock`, 'editable aggregate stock is forbidden; batches are the sole source of truth');
    }
    const facilityId = readBoundedString(item, 'facilityId', `${ip}.facilityId`, 40, issues);
    const medicineId = readBoundedString(item, 'medicineId', `${ip}.medicineId`, 40, issues);
    if (facilityId !== null && !facilityIds.has(facilityId)) {
      pushIssue(issues, `${ip}.facilityId`, `unknown facility '${facilityId}'`);
    }
    if (medicineId !== null && !medicineIds.has(medicineId)) {
      pushIssue(issues, `${ip}.medicineId`, `unknown medicine '${medicineId}'`);
    }
    if (facilityId !== null && medicineId !== null) {
      const pair = `${facilityId}:${medicineId}`;
      if (seenPairs.has(pair)) pushIssue(issues, ip, `duplicate inventory record '${pair}'`);
      seenPairs.add(pair);
    }

    const facKey = facilityId ?? `__invalid_${i}`;
    const facBatches = batchIdsByFacility.get(facKey) ?? new Set<string>();
    batchIdsByFacility.set(facKey, facBatches);
    const facReceipts = receiptIdsByFacility.get(facKey) ?? new Set<string>();
    receiptIdsByFacility.set(facKey, facReceipts);

    const batches = validateBatches(item['batches'], medicineId ?? '', facBatches, `${ip}.batches`, issues);
    const consumptionHistory = validateHistory(item['consumptionHistory'], `${ip}.consumptionHistory`, issues);
    const incomingReceipts = validateReceipts(item['incomingReceipts'], medicineId ?? '', facReceipts, `${ip}.incomingReceipts`, issues);

    if (facilityId !== null && medicineId !== null) {
      records.push({ facilityId, medicineId, batches, consumptionHistory, incomingReceipts });
    }
  }
  return records;
}

export function validateScenarioDataset(input: unknown): ValidationResult<ScenarioDataset> {
  const issues: ValidationIssue[] = [];
  if (!isPlainRecord(input)) {
    return { ok: false, issues: [{ path: 'scenario', message: 'must be an object' }] };
  }

  const id = readBoundedString(input, 'id', 'scenario.id', 60, issues);
  const name = readBoundedString(input, 'name', 'scenario.name', 120, issues);
  const isSimulated = readBoolean(input, 'isSimulated', 'scenario.isSimulated', issues);
  if (isSimulated === false) {
    pushIssue(issues, 'scenario.isSimulated', 'must be true; live operational datasets are out of scope');
  }
  const referenceDate = readIsoDate(input, 'referenceDate', 'scenario.referenceDate', issues);
  const currency = input['currency'];
  if (currency !== 'USD') {
    pushIssue(issues, 'scenario.currency', "must be 'USD'");
  }
  const version = readInteger(input, 'version', 'scenario.version', 0, 1_000_000, issues);

  const facilities = validateFacilities(input['facilities'], issues);
  const medicines = validateMedicines(input['medicines'], issues);
  const facilityIds = new Set((facilities ?? []).map((f) => f.id));
  const medicineIds = new Set((medicines ?? []).map((m) => m.id));
  const routes = validateRoutes(input['routes'], facilityIds, issues);
  const inventory = validateInventory(input['inventory'], facilityIds, medicineIds, issues);

  if (
    issues.length > 0 ||
    id === null ||
    name === null ||
    isSimulated !== true ||
    referenceDate === null ||
    currency !== 'USD' ||
    version === null ||
    facilities === null ||
    medicines === null ||
    routes === null
  ) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      id,
      name,
      isSimulated: true,
      referenceDate,
      currency,
      version,
      facilities,
      medicines,
      routes,
      inventory,
    },
  };
}
