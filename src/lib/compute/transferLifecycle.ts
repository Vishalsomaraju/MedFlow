import type { Batch, ScenarioDataset, TransferStatus } from '@shared/contracts/domain';
import type {
  NetworkEvaluation,
  TransferAction,
  TransferTransitionResult,
} from '@shared/contracts/lifecycle';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import type { TransferProposal } from '@shared/contracts/redistribution';
import type { PersistedProposalOverride } from '@/lib/validation/persistedStateValidator';
import { validateScenarioDataset } from '@/lib/validation/scenarioValidator';
import { analyzeAllExpiryRisks } from './expiryEngine';
import { buildProcurementPlan } from './procurementEngine';
import { generateRedistributionPlan } from './redistributionEngine';
import { predictAllStockouts } from './stockoutEngine';
import { validateProposalForCommit, verifyNetworkQuantityConservation } from './transferCommitValidation';

const ACTION_TARGET_STATUS: Record<TransferAction, TransferStatus> = {
  approve: 'approved',
  dispatch: 'dispatched',
  receive: 'received',
  reject: 'rejected',
};

const LEGAL_TRANSITIONS: Record<TransferStatus, readonly TransferAction[]> = {
  proposed: ['approve', 'reject'],
  approved: ['dispatch', 'receive', 'reject'],
  dispatched: ['receive'],
  received: [],
  rejected: [],
  stale: [],
};

function mergeProposalsWithActive(
  activeOverrides: readonly TransferProposal[],
  freshProposals: readonly TransferProposal[],
): readonly TransferProposal[] {
  const overrideIds = new Set(activeOverrides.map((p) => p.id));
  const merged = [...activeOverrides];
  for (const p of freshProposals) {
    if (!overrideIds.has(p.id)) merged.push(p);
  }
  return merged;
}

export function recomputeNetworkState(
  scenario: ScenarioDataset,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
  carriedProposals: readonly TransferProposal[] = [],
): NetworkEvaluation {
  const validation = validateScenarioDataset(scenario);
  if (!validation.ok) {
    throw new RangeError(`Invalid scenario state: ${validation.issues[0]?.message ?? 'unknown validation error'}`);
  }
  const stockouts = predictAllStockouts(scenario, policy);
  const expiry = analyzeAllExpiryRisks(scenario, policy);
  const activeReservations = carriedProposals.filter(
    (p) =>
      p.scenarioVersion === scenario.version &&
      (p.status === 'approved' || p.status === 'dispatched' || p.status === 'rejected'),
  );
  const redistribution = generateRedistributionPlan(
    scenario,
    stockouts,
    expiry.summaries,
    policy,
    activeReservations,
  );
  const currentProposals = mergeProposalsWithActive(
    carriedProposals.filter(
      (p) => p.status === 'received' || (p.scenarioVersion === scenario.version && p.status !== 'proposed'),
    ),
    redistribution.proposals,
  );
  const procurement = buildProcurementPlan(scenario, stockouts, currentProposals, policy);

  return {
    scenario,
    stockouts,
    expirySummaries: expiry.summaries,
    expiryBatches: expiry.batchAssessments,
    redistribution: { ...redistribution, proposals: currentProposals },
    procurement,
  };
}

function applyBatchMovement(scenario: ScenarioDataset, proposal: TransferProposal): ScenarioDataset {
  const nextInventory = scenario.inventory.map((rec) => {
    if (rec.medicineId !== proposal.medicineId) return rec;
    if (rec.facilityId === proposal.sourceFacilityId) {
      return {
        ...rec,
        batches: rec.batches.map((b) =>
          b.id === proposal.batchId ? { ...b, quantityUnits: b.quantityUnits - proposal.transferUnits } : b,
        ),
      };
    }
    if (rec.facilityId === proposal.targetFacilityId) {
      const existing = rec.batches.find((b) => b.id === proposal.batchId);
      const nextBatches: readonly Batch[] = existing
        ? rec.batches.map((b) =>
            b.id === proposal.batchId ? { ...b, quantityUnits: b.quantityUnits + proposal.transferUnits } : b,
          )
        : [
            ...rec.batches,
            {
              id: proposal.batchId,
              medicineId: proposal.medicineId,
              quantityUnits: proposal.transferUnits,
              expiryDate: proposal.batchExpiryDate,
            },
          ];
      return { ...rec, batches: nextBatches };
    }
    return rec;
  });

  return {
    ...scenario,
    version: scenario.version + 1,
    inventory: nextInventory,
  };
}

export function applyTransferAction(
  scenario: ScenarioDataset,
  proposals: readonly TransferProposal[],
  proposalId: string,
  action: TransferAction,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): TransferTransitionResult {
  const target = proposals.find((p) => p.id === proposalId);
  if (!target) {
    return { ok: false, code: 'PROPOSAL_NOT_FOUND', message: `Proposal '${proposalId}' not found.`, proposals };
  }

  const desiredStatus = ACTION_TARGET_STATUS[action];
  if (target.status === desiredStatus) {
    const evaluation = recomputeNetworkState(scenario, policy, proposals);
    const preservedTerminal = proposals.filter((p) => p.status === 'received' || (p.scenarioVersion === scenario.version && p.status === 'rejected'));
    const nextList = mergeProposalsWithActive(preservedTerminal, evaluation.redistribution.proposals);
    return {
      ok: true,
      idempotentNoOp: true,
      previousStatus: target.status,
      nextStatus: target.status,
      updatedProposal: target,
      proposals: nextList,
      evaluation,
    };
  }

  if (target.status === 'received' || target.status === 'rejected') {
    return {
      ok: false,
      code: 'ILLEGAL_STATUS_TRANSITION',
      message: `Cannot perform '${action}' from terminal status '${target.status}'.`,
      proposals,
    };
  }

  if (target.status === 'stale' || target.scenarioVersion !== scenario.version) {
    const markedStale = proposals.map((p) =>
      p.id === proposalId && p.status !== 'received' && p.status !== 'rejected'
        ? { ...p, status: 'stale' as const }
        : p,
    );
    return {
      ok: false,
      code: 'STALE_PROPOSAL_VERSION',
      message: 'Proposal version does not match current scenario version and must be recalculated.',
      proposals: markedStale,
    };
  }

  if (!LEGAL_TRANSITIONS[target.status].includes(action)) {
    return {
      ok: false,
      code: 'ILLEGAL_STATUS_TRANSITION',
      message: `Cannot perform '${action}' from status '${target.status}'.`,
      proposals,
    };
  }

  if (action !== 'receive') {
    const updatedProposal: TransferProposal = { ...target, status: desiredStatus };
    const nextProposals = proposals.map((p) => (p.id === proposalId ? updatedProposal : p));
    const evaluation = recomputeNetworkState(scenario, policy, nextProposals);
    return {
      ok: true,
      idempotentNoOp: false,
      previousStatus: target.status,
      nextStatus: desiredStatus,
      updatedProposal,
      proposals: evaluation.redistribution.proposals,
      evaluation,
    };
  }

  const commitCheck = validateProposalForCommit(scenario, target, policy);
  if (!commitCheck.ok) {
    return { ok: false, code: commitCheck.code, message: commitCheck.message, proposals };
  }

  const nextScenario = applyBatchMovement(scenario, target);
  const validation = validateScenarioDataset(nextScenario);
  if (!validation.ok) {
    return {
      ok: false,
      code: 'INVALID_SCENARIO_STATE',
      message: validation.issues[0]?.message ?? 'Resulting scenario failed validation.',
      proposals,
    };
  }
  if (!verifyNetworkQuantityConservation(scenario, nextScenario)) {
    return {
      ok: false,
      code: 'CONSERVATION_VIOLATION',
      message: 'Network quantity conservation check failed.',
      proposals,
    };
  }

  const priorReceived = proposals.filter((p) => p.status === 'received');
  const receivedProposal: TransferProposal = { ...target, status: 'received' };
  const evaluation = recomputeNetworkState(nextScenario, policy, []);
  const proposalsWithReceived = [...priorReceived, receivedProposal, ...evaluation.redistribution.proposals];

  return {
    ok: true,
    idempotentNoOp: false,
    previousStatus: target.status,
    nextStatus: 'received',
    updatedProposal: receivedProposal,
    proposals: proposalsWithReceived,
    evaluation,
  };
}

export type RestoreSimulationResult =
  | { readonly ok: true; readonly evaluation: NetworkEvaluation }
  | { readonly ok: false; readonly reason: string };

function verifyCommittedAggregateConstraints(
  scenario: ScenarioDataset,
  proposals: readonly TransferProposal[],
  policy: SupplyPolicyConfig,
): boolean {
  const active = proposals.filter(
    (p) => p.scenarioVersion === scenario.version && (p.status === 'approved' || p.status === 'dispatched'),
  );
  if (active.length === 0) return true;

  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const outboundByDonor = new Map<string, number>();
  const allocatedByBatch = new Map<string, number>();

  for (const p of active) {
    const check = validateProposalForCommit(scenario, p, policy);
    if (!check.ok) return false;
    const donorKey = `${p.sourceFacilityId}:${p.medicineId}`;
    outboundByDonor.set(donorKey, (outboundByDonor.get(donorKey) ?? 0) + p.transferUnits);
    const batchKey = `${p.sourceFacilityId}:${p.batchId}`;
    allocatedByBatch.set(batchKey, (allocatedByBatch.get(batchKey) ?? 0) + p.transferUnits);
  }

  for (const inv of scenario.inventory) {
    for (const batch of inv.batches) {
      const used = allocatedByBatch.get(`${inv.facilityId}:${batch.id}`) ?? 0;
      if (used > batch.quantityUnits) return false;
    }
    const totalOut = outboundByDonor.get(`${inv.facilityId}:${inv.medicineId}`) ?? 0;
    if (totalOut > 0) {
      const med = medMap.get(inv.medicineId);
      if (!med) return false;
      const so = predictAllStockouts({ ...scenario, inventory: [inv] }, policy)[0];
      if (!so || so.state !== 'forecasted') return false;
      const reserve = Math.ceil(so.forecastDailyDemand * (med.leadTimeDays + policy.donorSafetyBufferDays));
      if (so.usableStockUnits - totalOut < reserve) return false;
    }
  }
  return true;
}

/**
 * Restores scenario state deterministically from validated persisted overrides.
 * Recomputes proposals from scenario batches first; never trusts stored proposal quantities or routes.
 */
export function restoreScenarioWithOverrides(
  scenario: ScenarioDataset,
  overrides: readonly PersistedProposalOverride[],
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): RestoreSimulationResult {
  try {
    let evaluation = recomputeNetworkState(scenario, policy, []);
    let workingProposals = evaluation.redistribution.proposals;
    const seenIds = new Set<string>();

    for (const override of overrides) {
      if (seenIds.has(override.id)) {
        return { ok: false, reason: `Duplicate proposal override '${override.id}'.` };
      }
      seenIds.add(override.id);
      if (override.scenarioVersion !== scenario.version) {
        return { ok: false, reason: 'Saved proposal override version does not match scenario version.' };
      }

      const actions: readonly TransferAction[] =
        override.status === 'dispatched' ? ['approve', 'dispatch'] : [override.status === 'approved' ? 'approve' : 'reject'];

      for (const action of actions) {
        const res = applyTransferAction(scenario, workingProposals, override.id, action, policy);
        if (!res.ok) {
          return { ok: false, reason: res.message };
        }
        evaluation = res.evaluation;
        workingProposals = res.proposals;
      }
    }

    if (!verifyCommittedAggregateConstraints(scenario, evaluation.redistribution.proposals, policy)) {
      return { ok: false, reason: 'Restored active proposals breach donor reserve or batch capacity.' };
    }

    return { ok: true, evaluation };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : 'Unable to restore persisted simulation state.',
    };
  }
}
