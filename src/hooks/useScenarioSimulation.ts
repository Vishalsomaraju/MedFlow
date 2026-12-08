import { useCallback, useState } from 'react';
import type { ScenarioDataset } from '@shared/contracts/domain';
import type { NetworkEvaluation, TransferAction } from '@shared/contracts/lifecycle';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import type { TransferProposal } from '@shared/contracts/redistribution';
import {
  advanceSimulationDate,
  appendDemandObservation,
  type SimulatedConsumptionInput,
  type SimulatedDemandInput,
  type SimulatedShipmentInput,
  simulateConsumptionEvent,
  simulateShipmentReceipt,
  type SimulationMutationResult,
} from '@/lib/compute/inventorySimulation';
import {
  applyTransferAction,
  recomputeNetworkState,
  restoreScenarioWithOverrides,
} from '@/lib/compute/transferLifecycle';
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
  readonly storageWarning: string | null;
}

function getBundledScenario(scenarioId: ScenarioId): ScenarioDataset {
  return scenarioId === 'regional' ? REGIONAL_SCENARIO : BENCHMARK_SCENARIO;
}

function buildSafeBundle(scenarioId: ScenarioId): SimulationBundle {
  const fallback = getBundledScenario(scenarioId);
  const loaded = loadSimulationState(scenarioId, fallback);
  const restored = restoreScenarioWithOverrides(
    loaded.scenario,
    loaded.proposalOverrides,
    DEFAULT_SUPPLY_POLICY,
  );

  if (restored.ok) {
    return {
      scenarioId,
      evaluation: restored.evaluation,
      proposals: restored.evaluation.redistribution.proposals,
      recoveryNotice: loaded.recoveryReason,
      storageWarning: null,
    };
  }

  clearSimulationState(scenarioId);
  const evaluation = recomputeNetworkState(fallback, DEFAULT_SUPPLY_POLICY, []);
  return {
    scenarioId,
    evaluation,
    proposals: evaluation.redistribution.proposals,
    recoveryNotice: `Saved simulation overrides failed deterministic verification (${restored.reason}) and were reset to the bundled default.`,
    storageWarning: null,
  };
}

export function useScenarioSimulation() {
  const [bundle, setBundle] = useState<SimulationBundle>(() =>
    buildSafeBundle(loadActiveScenarioId('benchmark')),
  );
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);

  const commitMutationResult = useCallback(
    (result: SimulationMutationResult) => {
      if (!result.ok) {
        setFeedback({ type: 'error', message: result.message });
        return;
      }
      const nextProposals = result.evaluation.redistribution.proposals;
      const persisted = saveSimulationState(bundle.scenarioId, result.evaluation.scenario, nextProposals);
      setBundle((prev) => ({
        ...prev,
        evaluation: result.evaluation,
        proposals: nextProposals,
        storageWarning: persisted.ok
          ? null
          : 'Simulation change applied in memory, but browser localStorage could not save it and may be lost on refresh.',
      }));
      setFeedback({
        type: 'success',
        message: persisted.ok ? result.summary : `${result.summary} (Not persisted locally.)`,
      });
    },
    [bundle.scenarioId],
  );

  const switchScenario = useCallback((nextId: ScenarioId) => {
    const savedId = saveActiveScenarioId(nextId);
    const nextBundle = buildSafeBundle(nextId);
    setBundle({
      ...nextBundle,
      storageWarning: savedId
        ? nextBundle.storageWarning
        : 'Browser localStorage could not be written; active scenario selection may not persist on refresh.',
    });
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
      storageWarning: null,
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
        setBundle((prev) => ({ ...prev, proposals: result.proposals }));
        setFeedback({ type: 'error', message: result.message });
        return;
      }

      const persisted = saveSimulationState(bundle.scenarioId, result.evaluation.scenario, result.proposals);
      setBundle((prev) => ({
        ...prev,
        evaluation: result.evaluation,
        proposals: result.proposals,
        storageWarning: persisted.ok
          ? null
          : 'Simulated change applied in memory, but browser localStorage could not save it and may be lost on refresh.',
      }));
      setFeedback({
        type: 'success',
        message: result.idempotentNoOp
          ? `Proposal ${proposalId} is already ${result.nextStatus} (no duplicate change applied).`
          : persisted.ok
            ? `Simulated action applied: ${proposalId} moved to ${result.nextStatus}.`
            : `Simulated action applied in memory (${proposalId} moved to ${result.nextStatus}), but local persistence failed.`,
      });
    },
    [bundle],
  );

  const simulateShipment = useCallback(
    (input: SimulatedShipmentInput) =>
      commitMutationResult(
        simulateShipmentReceipt(bundle.evaluation.scenario, input, DEFAULT_SUPPLY_POLICY, bundle.proposals),
      ),
    [bundle.evaluation.scenario, bundle.proposals, commitMutationResult],
  );

  const advanceDate = useCallback(
    (days = 1) =>
      commitMutationResult(
        advanceSimulationDate(bundle.evaluation.scenario, days, DEFAULT_SUPPLY_POLICY, bundle.proposals),
      ),
    [bundle.evaluation.scenario, bundle.proposals, commitMutationResult],
  );

  const simulateConsumption = useCallback(
    (input: SimulatedConsumptionInput) =>
      commitMutationResult(
        simulateConsumptionEvent(bundle.evaluation.scenario, input, DEFAULT_SUPPLY_POLICY, bundle.proposals),
      ),
    [bundle.evaluation.scenario, bundle.proposals, commitMutationResult],
  );

  const addDemandObservation = useCallback(
    (input: SimulatedDemandInput) =>
      commitMutationResult(
        appendDemandObservation(bundle.evaluation.scenario, input, DEFAULT_SUPPLY_POLICY, bundle.proposals),
      ),
    [bundle.evaluation.scenario, bundle.proposals, commitMutationResult],
  );

  const dismissRecoveryNotice = useCallback(() => {
    setBundle((prev) => ({ ...prev, recoveryNotice: null }));
  }, []);

  const dismissStorageWarning = useCallback(() => {
    setBundle((prev) => ({ ...prev, storageWarning: null }));
  }, []);

  const dismissFeedback = useCallback(() => {
    setFeedback(null);
  }, []);

  return {
    scenarioId: bundle.scenarioId,
    evaluation: bundle.evaluation,
    proposals: bundle.proposals,
    recoveryNotice: bundle.recoveryNotice,
    storageWarning: bundle.storageWarning,
    feedback,
    switchScenario,
    resetScenario,
    performTransferAction,
    simulateShipment,
    advanceDate,
    simulateConsumption,
    addDemandObservation,
    dismissRecoveryNotice,
    dismissStorageWarning,
    dismissFeedback,
  };
}
