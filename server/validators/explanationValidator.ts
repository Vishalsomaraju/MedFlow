import type { ValidationIssue, ValidationResult } from '@shared/contracts/domain';
import type {
  ExplanationRequest,
  ProposalStatusOverride,
  SupplyExplanation,
  TrustedExplanationFacts,
} from '@shared/contracts/explanation';
import { isPlainRecord, pushIssue, readBoundedString, readInteger } from '@/lib/validation/primitives';
import { validateScenarioDataset } from '@/lib/validation/scenarioValidator';

const TOP_LEVEL_KEYS = new Set(['scenario', 'proposalOverrides', 'question']);
const SCENARIO_KEYS = new Set([
  'id',
  'name',
  'isSimulated',
  'referenceDate',
  'currency',
  'version',
  'facilities',
  'medicines',
  'routes',
  'inventory',
]);
const OVERRIDE_KEYS = new Set(['id', 'status', 'scenarioVersion']);
const OUTPUT_KEYS = new Set([
  'summary',
  'whyAtRisk',
  'donorDecisions',
  'quantityCaps',
  'procurementGuidance',
]);

const CONTROL_CHARS = new RegExp(
  `[${String.fromCharCode(0)}-${String.fromCharCode(31)}${String.fromCharCode(127)}]`,
  'g',
);
const HTML_TAG_PATTERN = /<[a-z!/][^>]*>/i;
const CLINICAL_PATTERN = /\b(substitute|alternative drug|replace with|diagnos(e|is)|prescribe)\b/i;
const ID_TOKEN_PATTERN = /\b(?:FAC|MED|BCH|XFER|PROP)-[A-Za-z0-9-]+\b/g;
const ISO_DATE_PATTERN = /\b\d{4}-\d{2}-\d{2}\b/g;
const NUMBER_PATTERN = /\b\d+(?:\.\d+)?\b/g;

function rejectUnknownKeys(
  obj: Record<string, unknown>,
  allowed: ReadonlySet<string>,
  prefix: string,
  issues: ValidationIssue[],
): void {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      pushIssue(issues, `${prefix}.${key}`, `Unknown field '${key}' is not permitted`);
    }
  }
}

export function sanitizeQuestion(raw: unknown, issues: ValidationIssue[]): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string') {
    pushIssue(issues, 'question', 'must be a string');
    return undefined;
  }
  const cleaned = raw.replace(CONTROL_CHARS, '').trim();
  if (cleaned.length > 300) {
    pushIssue(issues, 'question', 'must be 300 characters or fewer');
    return undefined;
  }
  return cleaned;
}

export function validateExplanationRequest(body: unknown): ValidationResult<ExplanationRequest> {
  const issues: ValidationIssue[] = [];
  if (!isPlainRecord(body)) {
    return { ok: false, issues: [{ path: 'body', message: 'Request body must be a JSON object' }] };
  }
  rejectUnknownKeys(body, TOP_LEVEL_KEYS, 'body', issues);

  if (isPlainRecord(body['scenario'])) {
    rejectUnknownKeys(body['scenario'], SCENARIO_KEYS, 'scenario', issues);
  }
  const scenarioResult = validateScenarioDataset(body['scenario']);
  if (!scenarioResult.ok) issues.push(...scenarioResult.issues);

  const question = sanitizeQuestion(body['question'], issues);

  const overrides: ProposalStatusOverride[] = [];
  if (body['proposalOverrides'] !== undefined) {
    const rawList = body['proposalOverrides'];
    if (!Array.isArray(rawList) || rawList.length > 50) {
      pushIssue(issues, 'proposalOverrides', 'must be an array of at most 50 items');
    } else {
      for (let i = 0; i < rawList.length; i += 1) {
        const item = rawList[i];
        const p = `proposalOverrides[${i}]`;
        if (!isPlainRecord(item)) {
          pushIssue(issues, p, 'must be an object');
          continue;
        }
        rejectUnknownKeys(item, OVERRIDE_KEYS, p, issues);
        const id = readBoundedString(item, 'id', `${p}.id`, 160, issues);
        const status = item['status'];
        if (status !== 'approved' && status !== 'dispatched' && status !== 'rejected') {
          pushIssue(issues, `${p}.status`, "must be 'approved', 'dispatched', or 'rejected'");
        }
        const scenarioVersion = readInteger(item, 'scenarioVersion', `${p}.scenarioVersion`, 0, 1_000_000, issues);
        if (
          id !== null &&
          (status === 'approved' || status === 'dispatched' || status === 'rejected') &&
          scenarioVersion !== null
        ) {
          overrides.push({ id, status, scenarioVersion });
        }
      }
    }
  }

  if (issues.length > 0 || !scenarioResult.ok) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      scenario: scenarioResult.value,
      ...(overrides.length > 0 ? { proposalOverrides: overrides } : {}),
      ...(question !== undefined && question.length > 0 ? { question } : {}),
    },
  };
}

function validateStringList(raw: unknown, minLen: number, maxItems: number): readonly string[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > maxItems) return null;
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') return null;
    const cleaned = item.replace(CONTROL_CHARS, '').trim();
    if (cleaned.length < minLen || cleaned.length > 260) return null;
    if (HTML_TAG_PATTERN.test(cleaned) || CLINICAL_PATTERN.test(cleaned)) return null;
    out.push(cleaned);
  }
  return out;
}

export function parseAndVerifyGeminiOutput(
  rawText: string,
  facts: TrustedExplanationFacts,
): Omit<SupplyExplanation, 'generatedBy' | 'cached'> | null {
  const trimmed = rawText.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (!isPlainRecord(parsed)) return null;

  for (const key of Object.keys(parsed)) {
    if (!OUTPUT_KEYS.has(key)) return null;
  }
  for (const required of OUTPUT_KEYS) {
    if (!(required in parsed)) return null;
  }

  const rawSummary = parsed['summary'];
  if (typeof rawSummary !== 'string') return null;
  const summary = rawSummary.replace(CONTROL_CHARS, '').trim();
  if (summary.length < 10 || summary.length > 400) return null;
  if (HTML_TAG_PATTERN.test(summary) || CLINICAL_PATTERN.test(summary)) return null;

  const whyAtRisk = validateStringList(parsed['whyAtRisk'], 5, 8);
  const donorDecisions = validateStringList(parsed['donorDecisions'], 5, 8);
  const quantityCaps = validateStringList(parsed['quantityCaps'], 5, 8);
  const procurementGuidance = validateStringList(parsed['procurementGuidance'], 5, 8);
  if (!whyAtRisk || !donorDecisions || !quantityCaps || !procurementGuidance) return null;

  const allText = [summary, ...whyAtRisk, ...donorDecisions, ...quantityCaps, ...procurementGuidance].join(' ');
  const idSet = new Set(facts.knownIds);
  const dateSet = new Set(facts.knownDates);

  for (const match of allText.matchAll(ID_TOKEN_PATTERN)) {
    if (!idSet.has(match[0])) return null;
  }
  for (const match of allText.matchAll(ISO_DATE_PATTERN)) {
    if (!dateSet.has(match[0])) return null;
  }

  const textWithoutIdsOrDates = allText.replace(ID_TOKEN_PATTERN, ' ').replace(ISO_DATE_PATTERN, ' ');
  for (const match of textWithoutIdsOrDates.matchAll(NUMBER_PATTERN)) {
    const val = Number(match[0]);
    if (!Number.isFinite(val)) return null;
    const grounded = facts.knownNumbers.some((known) => Math.abs(known - val) < 1e-6);
    if (!grounded) return null;
  }

  return { summary, whyAtRisk, donorDecisions, quantityCaps, procurementGuidance };
}
