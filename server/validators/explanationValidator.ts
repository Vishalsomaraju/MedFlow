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
const TRANSFER_STATUS_WORDS = ['proposed', 'approved', 'dispatched', 'received', 'rejected', 'stale'] as const;

const CONTROL_CHARS = new RegExp(
  `[${String.fromCharCode(0)}-${String.fromCharCode(31)}${String.fromCharCode(127)}]`,
  'g',
);
const HTML_TAG_PATTERN = /<[a-z!/][^>]*>/i;
const CLINICAL_PATTERN = /\b(substitute|alternative drug|replace with|diagnos(e|is)|prescribe)\b/i;
const GENERAL_ID_TOKEN_PATTERN = /\b[A-Z]{2,}[A-Z0-9]*-[A-Za-z0-9-]+\b/g;
const ISO_DATE_PATTERN = /\b\d{4}-\d{2}-\d{2}\b/g;
const SIGNED_COMMA_NUMBER_PATTERN = /(?<![A-Za-z0-9])-?\d{1,3}(?:,\d{3})*(?:\.\d+)?|-?\d+(?:\.\d+)?/g;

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
  const seenOverrideIds = new Set<string>();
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
        if (id !== null) {
          if (seenOverrideIds.has(id)) pushIssue(issues, `${p}.id`, `duplicate override id '${id}'`);
          seenOverrideIds.add(id);
        }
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findMentionedEntities(statement: string, candidates: readonly string[]): readonly string[] {
  const found: string[] = [];
  for (const id of candidates) {
    const pattern = new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(id)}(?![A-Za-z0-9-])`);
    if (pattern.test(statement)) found.push(id);
  }
  return found;
}

function stripKnownIdsAndDates(statement: string, sortedKnownIds: readonly string[]): string {
  let stripped = statement.replace(ISO_DATE_PATTERN, ' ');
  for (const id of sortedKnownIds) {
    const pattern = new RegExp(`(?<![A-Za-z0-9-])${escapeRegExp(id)}(?![A-Za-z0-9-])`, 'g');
    stripped = stripped.replace(pattern, ' ');
  }
  return stripped;
}

function isStatementRelationallyGrounded(
  statement: string,
  facts: TrustedExplanationFacts,
  idSet: ReadonlySet<string>,
  dateSet: ReadonlySet<string>,
  sortedKnownIds: readonly string[],
  allowNetworkSummary: boolean,
): boolean {
  // 1. Reject any uppercase-prefixed identifier token absent from known scenario IDs
  for (const match of statement.matchAll(GENERAL_ID_TOKEN_PATTERN)) {
    if (!idSet.has(match[0])) return false;
  }

  // 2. Reject unsupported ISO dates anywhere in statement
  const mentionedDates: string[] = [];
  for (const match of statement.matchAll(ISO_DATE_PATTERN)) {
    if (!dateSet.has(match[0])) return false;
    mentionedDates.push(match[0]);
  }

  const mentionedProps = findMentionedEntities(statement, facts.proposalIds);
  const mentionedBatches = findMentionedEntities(statement, facts.batchIds);
  const mentionedFacs = findMentionedEntities(statement, facts.facilityIds);
  const mentionedMeds = findMentionedEntities(statement, facts.medicineIds);

  // 3. Enforce explicit proposal ID relational integrity & status non-contradiction
  for (const propId of mentionedProps) {
    const prop = facts.proposals.find((p) => p.id === propId);
    if (!prop) return false;
    if (mentionedMeds.some((m) => m !== prop.medicineId)) return false;
    if (mentionedBatches.some((b) => b !== prop.batchId)) return false;
    if (mentionedFacs.some((f) => f !== prop.sourceFacilityId && f !== prop.targetFacilityId)) return false;

    const statusMatches = TRANSFER_STATUS_WORDS.filter((w) => new RegExp(`\\b${w}\\b`, 'i').test(statement));
    if (statusMatches.some((w) => w !== prop.status)) return false;
  }

  // 4. Enforce batch relational integrity when batch IDs appear without conflicting multi-entity scope
  for (const batchId of mentionedBatches) {
    const holdingLines = facts.inventoryLines.filter((l) => l.batches.some((b) => b.batchId === batchId));
    if (holdingLines.length === 0) return false;
    if (mentionedMeds.length > 0 && !holdingLines.some((l) => mentionedMeds.includes(l.medicineId))) {
      return false;
    }
  }

  // 5. Extract signed/comma numbers after stripping exact known IDs & ISO dates
  const stripped = stripKnownIdsAndDates(statement, sortedKnownIds);
  const numbersInStmt: number[] = [];
  for (const match of stripped.matchAll(SIGNED_COMMA_NUMBER_PATTERN)) {
    const normalized = match[0].replace(/,/g, '');
    const val = Number(normalized);
    if (!Number.isFinite(val)) return false;
    numbersInStmt.push(val);
  }

  if (numbersInStmt.length === 0 && mentionedDates.length === 0) {
    return true;
  }

  // 6. Compute strictly scoped allowed numbers & dates from matching entities ONLY
  const hasAnyEntity =
    mentionedProps.length > 0 ||
    mentionedBatches.length > 0 ||
    mentionedFacs.length > 0 ||
    mentionedMeds.length > 0;

  if (!hasAnyEntity && !allowNetworkSummary) {
    return false;
  }

  const matchingProposals = facts.proposals.filter((p) => {
    if (mentionedProps.length > 0 && !mentionedProps.includes(p.id)) return false;
    if (mentionedBatches.length > 0 && !mentionedBatches.includes(p.batchId)) return false;
    if (mentionedMeds.length > 0 && !mentionedMeds.includes(p.medicineId)) return false;
    if (mentionedFacs.length > 0) {
      if (mentionedProps.length === 0 && mentionedBatches.length === 0) {
        // Require BOTH source and target facilities to match if attributing transfer facts without batch/proposal ID
        if (!mentionedFacs.includes(p.sourceFacilityId) || !mentionedFacs.includes(p.targetFacilityId)) {
          return false;
        }
      } else if (!mentionedFacs.includes(p.sourceFacilityId) && !mentionedFacs.includes(p.targetFacilityId)) {
        return false;
      }
    }
    return true;
  });

  if (mentionedProps.length > 0 && matchingProposals.length === 0) {
    return false;
  }

  const matchingLines = facts.inventoryLines.filter((l) => {
    if (mentionedProps.length > 0) return false; // proposal lines verify strictly against matchingProposals
    if (mentionedBatches.length > 0 && !l.batches.some((b) => mentionedBatches.includes(b.batchId))) return false;
    if (mentionedFacs.length > 0 && !mentionedFacs.includes(l.facilityId)) return false;
    if (mentionedMeds.length > 0 && !mentionedMeds.includes(l.medicineId)) return false;
    return true;
  });

  const matchingRejections = facts.rejections.filter((r) => {
    if (mentionedBatches.length > 0 && r.batchId && !mentionedBatches.includes(r.batchId)) return false;
    if (mentionedMeds.length > 0 && !mentionedMeds.includes(r.medicineId)) return false;
    if (mentionedFacs.length > 0 && !mentionedFacs.includes(r.sourceFacilityId) && !mentionedFacs.includes(r.targetFacilityId)) {
      return false;
    }
    return true;
  });

  const scopedNumbers = new Set<number>(allowNetworkSummary ? facts.networkNumbers : []);
  const scopedDates = new Set<string>([facts.referenceDate]);

  for (const p of matchingProposals) {
    for (const n of p.numbers) scopedNumbers.add(n);
    for (const d of p.dates) scopedDates.add(d);
  }
  for (const l of matchingLines) {
    if (mentionedBatches.length > 0) {
      for (const b of l.batches) {
        if (mentionedBatches.includes(b.batchId)) {
          scopedNumbers.add(b.quantityUnits);
          scopedNumbers.add(b.atRiskWastageUnits);
          scopedDates.add(b.expiryDate);
        }
      }
    } else {
      for (const n of l.numbers) scopedNumbers.add(n);
      for (const d of l.dates) scopedDates.add(d);
    }
  }
  for (const r of matchingRejections) {
    for (const n of r.numbers) scopedNumbers.add(n);
  }

  for (const d of mentionedDates) {
    if (!scopedDates.has(d)) return false;
  }
  for (const val of numbersInStmt) {
    let matched = false;
    for (const known of scopedNumbers) {
      if (Math.abs(known - val) < 1e-6) {
        matched = true;
        break;
      }
    }
    if (!matched) return false;
  }

  return true;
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

  const whyAtRisk = validateStringList(parsed['whyAtRisk'], 5, 6);
  const donorDecisions = validateStringList(parsed['donorDecisions'], 5, 6);
  const quantityCaps = validateStringList(parsed['quantityCaps'], 5, 6);
  const procurementGuidance = validateStringList(parsed['procurementGuidance'], 5, 6);
  if (!whyAtRisk || !donorDecisions || !quantityCaps || !procurementGuidance) return null;

  const idSet = new Set(facts.knownIds);
  const dateSet = new Set(facts.knownDates);
  const sortedKnownIds = [...facts.knownIds].sort((a, b) => b.length - a.length);

  if (!isStatementRelationallyGrounded(summary, facts, idSet, dateSet, sortedKnownIds, true)) {
    return null;
  }
  for (const list of [whyAtRisk, donorDecisions, quantityCaps, procurementGuidance]) {
    for (const item of list) {
      if (!isStatementRelationallyGrounded(item, facts, idSet, dateSet, sortedKnownIds, false)) {
        return null;
      }
    }
  }

  return { summary, whyAtRisk, donorDecisions, quantityCaps, procurementGuidance };
}
