import type {
  ExplanationRequest,
  ProposalStatusOverride,
  SupplyExplanation,
} from '@shared/contracts/explanation';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { generateDeterministicExplanation } from '@/lib/compute/explanationEngine';
import { recomputeNetworkState } from '@/lib/compute/transferLifecycle';
import { extractTrustedFacts } from '@/lib/compute/trustedFacts';
import type { ServerConfig } from '../config';
import { parseAndVerifyGeminiOutput } from '../validators/explanationValidator';
import { ExplanationCache } from './explanationCache';
import {
  buildExplanationPrompt,
  createFetchGeminiTransport,
  type GeminiTransport,
} from './geminiClient';

export interface SafeAuditEvent {
  readonly event: 'explanation_served' | 'explanation_fallback';
  readonly generatedBy: 'deterministic' | 'gemini';
  readonly cached: boolean;
  readonly reason?: string;
}

export type AuditLogger = (entry: SafeAuditEvent) => void;

export interface ExplanationServiceDeps {
  readonly config: ServerConfig;
  readonly cache?: ExplanationCache;
  readonly geminiTransport?: GeminiTransport | null;
  readonly auditLog?: AuditLogger;
}

function resolveProposalsWithOverrides(
  baseProposals: readonly TransferProposal[],
  overrides: readonly ProposalStatusOverride[] | undefined,
  scenarioVersion: number,
): readonly TransferProposal[] {
  if (!overrides || overrides.length === 0) return baseProposals;
  const overrideMap = new Map(
    overrides
      .filter((o) => o.scenarioVersion === scenarioVersion)
      .map((o) => [o.id, o.status]),
  );
  return baseProposals.map((p) => {
    const nextStatus = overrideMap.get(p.id);
    return nextStatus ? { ...p, status: nextStatus } : p;
  });
}

export function createExplanationService(deps: ExplanationServiceDeps) {
  const cache = deps.cache ?? new ExplanationCache();
  const transport =
    deps.geminiTransport !== undefined
      ? deps.geminiTransport
      : deps.config.geminiApiKey
        ? createFetchGeminiTransport(deps.config.geminiApiKey, deps.config.geminiModel)
        : null;

  return async function generateExplanation(req: ExplanationRequest): Promise<SupplyExplanation> {
    // Independently recompute all scenario facts on the server; never trust client telemetry.
    const initialEval = recomputeNetworkState(req.scenario, DEFAULT_SUPPLY_POLICY, []);
    const carried = resolveProposalsWithOverrides(
      initialEval.redistribution.proposals,
      req.proposalOverrides,
      req.scenario.version,
    );
    const evaluation =
      carried === initialEval.redistribution.proposals
        ? initialEval
        : recomputeNetworkState(req.scenario, DEFAULT_SUPPLY_POLICY, carried);

    const facts = extractTrustedFacts(evaluation);
    const cacheKey = cache.computeKey({
      facts: {
        scenarioId: facts.scenarioId,
        version: req.scenario.version,
        atRisk: facts.atRiskFacilities,
        proposals: facts.proposals,
        rejections: facts.rejections,
        procurement: facts.procurementActions,
      },
      question: req.question ?? '',
    });

    const cached = cache.get(cacheKey);
    if (cached) {
      deps.auditLog?.({ event: 'explanation_served', generatedBy: cached.generatedBy, cached: true });
      return { ...cached, cached: true };
    }

    if (!transport) {
      const det = generateDeterministicExplanation(evaluation, 'GEMINI_UNCONFIGURED');
      deps.auditLog?.({
        event: 'explanation_fallback',
        generatedBy: 'deterministic',
        cached: false,
        reason: 'GEMINI_UNCONFIGURED',
      });
      return det;
    }

    try {
      const prompt = buildExplanationPrompt(facts, req.question);
      const rawOutput = await transport(prompt, AbortSignal.timeout(deps.config.geminiTimeoutMs));
      const verified = parseAndVerifyGeminiOutput(rawOutput, facts);
      if (!verified) {
        const det = generateDeterministicExplanation(evaluation, 'AI_OUTPUT_REJECTED');
        deps.auditLog?.({
          event: 'explanation_fallback',
          generatedBy: 'deterministic',
          cached: false,
          reason: 'AI_OUTPUT_REJECTED',
        });
        return det;
      }
      const aiExplanation: SupplyExplanation = {
        ...verified,
        generatedBy: 'gemini',
        cached: false,
      };
      cache.set(cacheKey, aiExplanation);
      deps.auditLog?.({ event: 'explanation_served', generatedBy: 'gemini', cached: false });
      return aiExplanation;
    } catch (err) {
      const reason =
        err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')
          ? 'AI_TIMEOUT'
          : 'AI_PROVIDER_UNAVAILABLE';
      const det = generateDeterministicExplanation(evaluation, reason);
      deps.auditLog?.({
        event: 'explanation_fallback',
        generatedBy: 'deterministic',
        cached: false,
        reason,
      });
      return det;
    }
  };
}
