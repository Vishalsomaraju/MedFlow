import type { Medicine } from '@shared/contracts/domain';

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export function assertNonNegativeFinite(value: number, fieldName: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(`${fieldName} must be a non-negative finite number.`);
  }
}

export function assertPositiveFinite(value: number, fieldName: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${fieldName} must be a positive finite number.`);
  }
}

export function assertNonNegativeInteger(value: number, fieldName: string): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${fieldName} must be a non-negative integer.`);
  }
}

export function roundTo(value: number, decimals = 1): number {
  assertNonNegativeInteger(decimals, 'decimals');
  if (!Number.isFinite(value)) {
    throw new RangeError('value must be finite.');
  }
  const factor = 10 ** decimals;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

export function parseIsoDateToUtcMs(isoDate: string, fieldName = 'date'): number {
  if (!isValidIsoDate(isoDate)) {
    throw new RangeError(`${fieldName} must be a valid ISO YYYY-MM-DD date.`);
  }
  return Date.parse(`${isoDate}T00:00:00.000Z`);
}

export function daysBetweenIsoDates(fromDate: string, toDate: string): number {
  const fromMs = parseIsoDateToUtcMs(fromDate, 'fromDate');
  const toMs = parseIsoDateToUtcMs(toDate, 'toDate');
  return Math.round((toMs - fromMs) / MS_PER_DAY);
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const baseMs = parseIsoDateToUtcMs(isoDate, 'isoDate');
  assertNonNegativeFinite(days, 'days');
  const wholeDays = Math.floor(days);
  const next = new Date(baseMs + wholeDays * MS_PER_DAY);
  return next.toISOString().slice(0, 10);
}

export function hasExactMedicineIdentity(a: Medicine, b: Medicine): boolean {
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.strength === b.strength &&
    a.dosageForm === b.dosageForm &&
    a.unit === b.unit &&
    a.storageRequirement === b.storageRequirement
  );
}
