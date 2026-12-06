import type { ValidationIssue } from '@shared/contracts/domain';
import { isValidIsoDate } from '@/lib/compute/assertions';

export function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function pushIssue(issues: ValidationIssue[], path: string, message: string): void {
  issues.push({ path, message });
}

export function readBoundedString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  maxLength: number,
  issues: ValidationIssue[],
): string | null {
  const raw = obj[key];
  if (typeof raw !== 'string') {
    pushIssue(issues, path, 'must be a string');
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    pushIssue(issues, path, `must be between 1 and ${maxLength} characters`);
    return null;
  }
  return trimmed;
}

export function readBoolean(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  issues: ValidationIssue[],
): boolean | null {
  const raw = obj[key];
  if (typeof raw !== 'boolean') {
    pushIssue(issues, path, 'must be a boolean');
    return null;
  }
  return raw;
}

export function readFiniteNumber(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  min: number,
  max: number,
  inclusiveMin: boolean,
  issues: ValidationIssue[],
): number | null {
  const raw = obj[key];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    pushIssue(issues, path, 'must be a finite number');
    return null;
  }
  const minOk = inclusiveMin ? raw >= min : raw > min;
  if (!minOk || raw > max) {
    const lowerOp = inclusiveMin ? '>=' : '>';
    pushIssue(issues, path, `must be ${lowerOp} ${min} and <= ${max}`);
    return null;
  }
  return raw;
}

export function readInteger(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  min: number,
  max: number,
  issues: ValidationIssue[],
): number | null {
  const raw = obj[key];
  if (typeof raw !== 'number' || !Number.isInteger(raw) || raw < min || raw > max) {
    pushIssue(issues, path, `must be an integer between ${min} and ${max}`);
    return null;
  }
  return raw;
}

export function readIsoDate(
  obj: Record<string, unknown>,
  key: string,
  path: string,
  issues: ValidationIssue[],
): string | null {
  const raw = obj[key];
  if (typeof raw !== 'string' || !isValidIsoDate(raw)) {
    pushIssue(issues, path, 'must be a valid ISO YYYY-MM-DD date');
    return null;
  }
  return raw;
}
