import type { ScenarioDataset } from '@shared/contracts/domain';
import type {
  ExplanationRequest,
  ProposalStatusOverride,
  SupplyExplanation,
} from '@shared/contracts/explanation';
import type { TransferProposal } from '@shared/contracts/redistribution';

const ALLOWED_EXPLANATION_KEYS = new Set([
  'summary',
  'whyAtRisk',
  'donorDecisions',
  'quantityCaps',
  'procurementGuidance',
  'generatedBy',
  'fallbackReason',
  'cached',
]);

function isBoundedString(raw: unknown, maxLen: number): raw is string {
  return typeof raw === 'string' && raw.trim().length > 0 && raw.length <= maxLen;
}

function isStringList(raw: unknown, maxItems = 12, maxItemLen = 300): raw is readonly string[] {
  return (
    Array.isArray(raw) &&
    raw.length > 0 &&
    raw.length <= maxItems &&
    raw.every((item) => isBoundedString(item, maxItemLen))
  );
}

export function isSupplyExplanation(raw: unknown): raw is SupplyExplanation {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const obj = raw as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_EXPLANATION_KEYS.has(key)) return false;
  }
  const gen = obj['generatedBy'];
  const fallback = obj['fallbackReason'];
  const fallbackOk = fallback === undefined || isBoundedString(fallback, 80);

  return (
    isBoundedString(obj['summary'], 500) &&
    isStringList(obj['whyAtRisk']) &&
    isStringList(obj['donorDecisions']) &&
    isStringList(obj['quantityCaps']) &&
    isStringList(obj['procurementGuidance']) &&
    (gen === 'deterministic' || gen === 'gemini') &&
    typeof obj['cached'] === 'boolean' &&
    fallbackOk
  );
}

export function buildExplanationRequestPayload(
  scenario: ScenarioDataset,
  proposals: readonly TransferProposal[],
  question?: string,
): ExplanationRequest {
  const proposalOverrides: ProposalStatusOverride[] = proposals
    .filter(
      (p): p is TransferProposal & { readonly status: 'approved' | 'dispatched' | 'rejected' } =>
        p.scenarioVersion === scenario.version &&
        (p.status === 'approved' || p.status === 'dispatched' || p.status === 'rejected'),
    )
    .map((p) => ({
      id: p.id,
      status: p.status,
      scenarioVersion: p.scenarioVersion,
    }));

  const trimmedQuestion = question?.trim();
  return {
    scenario,
    ...(proposalOverrides.length > 0 ? { proposalOverrides } : {}),
    ...(trimmedQuestion ? { question: trimmedQuestion.slice(0, 300) } : {}),
  };
}

export async function fetchServerExplanation(
  payload: ExplanationRequest,
  timeoutMs = 6000,
): Promise<SupplyExplanation | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch('/api/explanations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const json: unknown = await response.json();
    return isSupplyExplanation(json) ? json : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
