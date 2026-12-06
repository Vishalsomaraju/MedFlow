import type { ScenarioDataset } from '@shared/contracts/domain';
import type {
  ExplanationRequest,
  ProposalStatusOverride,
  SupplyExplanation,
} from '@shared/contracts/explanation';
import type { TransferProposal } from '@shared/contracts/redistribution';

function isStringList(raw: unknown): raw is readonly string[] {
  return Array.isArray(raw) && raw.every((item) => typeof item === 'string');
}

function isSupplyExplanation(raw: unknown): raw is SupplyExplanation {
  if (typeof raw !== 'object' || raw === null) return false;
  const obj = raw as Record<string, unknown>;
  const gen = obj['generatedBy'];
  return (
    typeof obj['summary'] === 'string' &&
    isStringList(obj['whyAtRisk']) &&
    isStringList(obj['donorDecisions']) &&
    isStringList(obj['quantityCaps']) &&
    isStringList(obj['procurementGuidance']) &&
    (gen === 'deterministic' || gen === 'gemini') &&
    typeof obj['cached'] === 'boolean'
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
