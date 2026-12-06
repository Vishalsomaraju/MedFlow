import { useCallback, useState } from 'react';
import type { ScenarioDataset } from '@shared/contracts/domain';
import type { NetworkEvaluation, TransferAction } from '@shared/contracts/lifecycle';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { applyTransferAction, recomputeNetworkState } from '@/lib/compute/transferLifecycle';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { REGIONAL_SCENARIO } from '@/lib/constants/regionalScenario';
import {
  clearSimulationState,
  loadActiveScenarioId,
  loadSimulationState,
  saveActiveScenarioId,
  saveSimulationState,
  type ScenarioId,
} from '@/services/storageService';

export interface ActionFeedback {
  readonly type: 'success' | 'error';
  readonly message: string;
}

interface SimulationBundle {
  readonly scenarioId: ScenarioId;
  readonly evaluation: NetworkEvaluation;
  readonly proposals: readonly TransferProposal[];
  readonly recoveryNotice: string | null;
}

function getBundledScenario(scenarioId: ScenarioId): ScenarioDataset {
  return scenarioId === 'regional' ? REGIONAL_SCENARIO : BENCHMARK_SCENARIO;
}

function buildSafeBundle(scenarioId: ScenarioId): SimulationBundle {
  const fallback = getBundledScenario(scenarioId);
  const loaded = loadSimulationState(scenarioId, fallback);
  try {
    const evaluation = recomputeNetworkState(
      loaded.scenario,
      DEFAULT_SUPPLY_POLICY,
      loaded.carriedProposals,
    );
    const preservedTerminal = loaded.carriedProposals.filter(
      (p) =>
        p.status === 'received' ||
        (p.scenarioVersion === loaded.scenario.version && p.status === 'rejected'),
    );
    const ids = new Set(preservedTerminal.map((p) => p.id));
    const proposals = [
      ...preservedTerminal,
      ...evaluation.redistribution.proposals.filter((p) => !ids.has(p.id)),
    ];
    return {
      scenarioId,
      evaluation,
      proposals,
      recoveryNotice: loaded.recoveryReason,
    };
  } catch {
    clearSimulationState(scenarioId);
    const evaluation = recomputeNetworkState(fallback, DEFAULT_SUPPLY_POLICY, []);
    return {
      scenarioId,
      evaluation,
      proposals: evaluation.redistribution.proposals,
      recoveryNotice: 'Saved simulation state could not be recomputed and was reset to the bundled default.',
    };
  }
}

export function useScenarioSimulation() {
  const [bundle, setBundle] = useState<SimulationBundle>(() =>
    buildSafeBundle(loadActiveScenarioId('benchmark')),
  );
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const switchScenario = useCallback((nextId: ScenarioId) => {
    saveActiveScenarioId(nextId);
    setBundle(buildSafeBundle(nextId));
    setFeedback(null);
  }, []);

  const resetScenario = useCallback(() => {
    clearSimulationState(bundle.scenarioId);
    const fallback = getBundledScenario(bundle.scenarioId);
    const evaluation = recomputeNetworkState(fallback, DEFAULT_SUPPLY_POLICY, []);
    setBundle({
      scenarioId: bundle.scenarioId,
      evaluation,
      proposals: evaluation.redistribution.proposals,
      recoveryNotice: null,
    });
    setFeedback({
      type: 'success',
      message: `Reset ${fallback.name} to bundled baseline.`,
    });
  }, [bundle.scenarioId]);

  const performTransferAction = useCallback(
    (proposalId: string, action: TransferAction) => {
      const result = applyTransferAction(
        bundle.evaluation.scenario,
        bundle.proposals,
        proposalId,
        action,
        DEFAULT_SUPPLY_POLICY,
      );

      if (!result.ok) {
        setBundle((prev) => ({
          ...prev,
          proposals: result.proposals,
        }));
        setFeedback({ type: 'error', message: result.message });
        return;
      }

      saveSimulationState(
        bundle.scenarioId,
        result.evaluation.scenario,
        result.proposals,
      );
      setBundle((prev) => ({
        ...prev,
        evaluation: result.evaluation,
        proposals: result.proposals,
      }));
      setFeedback({
        type: 'success',
        message: result.idempotentNoOp
          ? `Proposal ${proposalId} is already ${result.nextStatus} (no duplicate change applied).`
          : `Simulated action applied: ${proposalId} moved to ${result.nextStatus}.`,
      });
    },
    [bundle],
  );

  const dismissRecoveryNotice = useCallback(() => {
    setBundle((prev) => ({ ...prev, recoveryNotice: null }));
  }, []);

  const dismissFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return {
    scenarioId: bundle.scenarioId,
    evaluation: bundle.evaluation,
    proposals: bundle.proposals,
    recoveryNotice: bundle.recoveryNotice,
    feedback,
    switchScenario,
    resetScenario,
    performTransferAction,
    dismissRecoveryNotice,
    dismissFeedback,
  };
}
