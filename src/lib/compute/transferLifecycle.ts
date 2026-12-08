import type { Batch, InTransitTransfer, ScenarioDataset, TransferStatus } from '@shared/contracts/domain';
import type {
  NetworkEvaluation,
  TransferAction,
  TransferTransitionResult,
} from '@shared/contracts/lifecycle';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import type { TransferProposal } from '@shared/contracts/redistribution';
import type { PersistedProposalOverride } from '@/lib/validation/persistedStateValidator';
import { validateScenarioDataset } from '@/lib/validation/scenarioValidator';
import { addDaysToIsoDate, daysBetweenIsoDates, roundTo } from './assertions';
import { analyzeAllExpiryRisks } from './expiryEngine';
import { buildProcurementPlan } from './procurementEngine';
import { computeProtectedReserveUnits } from './redistributionConstraints';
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

function buildProposalFromInTransit(
  scenario: ScenarioDataset,
  xfer: InTransitTransfer,
  stockouts: ReturnType<typeof predictAllStockouts>,
  prior: TransferProposal | undefined,
  policy: SupplyPolicyConfig,
): TransferProposal {
  const med = scenario.medicines.find((m) => m.id === xfer.medicineId);
  const route = scenario.routes.find(
    (r) => r.fromFacilityId === xfer.sourceFacilityId && r.toFacilityId === xfer.targetFacilityId,
  );
  const dstStockout = stockouts.find(
    (s) => s.facilityId === xfer.targetFacilityId && s.medicineId === xfer.medicineId,
  );
  const effectiveDeliveryDays =
    xfer.dispatchedDate === scenario.referenceDate
      ? xfer.effectiveDeliveryDays
      : roundTo(Math.max(0, daysBetweenIsoDates(scenario.referenceDate, xfer.expectedReadyDate)), 2);
  const batchDaysUntilExpiry = daysBetweenIsoDates(scenario.referenceDate, xfer.batchExpiryDate);
  const expiryRemainingDaysAfterHandling = roundTo(batchDaysUntilExpiry - effectiveDeliveryDays, 2);

  if (prior) {
    const arrivalMarginBeforeStockoutDays =
      dstStockout?.state === 'forecasted'
        ? roundTo(dstStockout.effectiveDaysOfCover - effectiveDeliveryDays, 2)
        : prior.arrivalMarginBeforeStockoutDays;
    return {
      ...prior,
      scenarioVersion: scenario.version,
      status: 'dispatched',
      batchDaysUntilExpiry,
      effectiveDeliveryDays,
      arrivalMarginBeforeStockoutDays,
      expiryRemainingDaysAfterHandling,
      ...(prior.invalidationReason !== undefined ? { invalidationReason: undefined } : {}),
    };
  }

  const recipientStockBeforeUnits = dstStockout?.usableStockUnits ?? 0;
  const recipientDemand = dstStockout?.state === 'forecasted' ? dstStockout.forecastDailyDemand : 0;
  const recipientStockAfterUnits = recipientStockBeforeUnits + xfer.transferUnits;
  const recipientDaysOfCoverBefore =
    recipientDemand > 0 ? roundTo(recipientStockBeforeUnits / recipientDemand, 1) : 0;
  const recipientDaysOfCoverAfter =
    recipientDemand > 0 ? roundTo(recipientStockAfterUnits / recipientDemand, 1) : 0;
  const arrivalMarginBeforeStockoutDays =
    dstStockout?.state === 'forecasted'
      ? roundTo(dstStockout.effectiveDaysOfCover - effectiveDeliveryDays, 2)
      : 0;
  const srcStockout = stockouts.find(
    (s) => s.facilityId === xfer.sourceFacilityId && s.medicineId === xfer.medicineId,
  );
  const donorStockAfterUnits = srcStockout?.usableStockUnits ?? 0;
  const donorStockBeforeUnits = donorStockAfterUnits + xfer.transferUnits;
  const donorDemand = srcStockout?.state === 'forecasted' ? srcStockout.forecastDailyDemand : null;
  const reserve =
    srcStockout && med ? (computeProtectedReserveUnits(srcStockout, med.leadTimeDays, policy) ?? 0) : 0;
  const maxCap = route?.maxCapacityUnits ?? xfer.transferUnits;

  return {
    id: xfer.id,
    scenarioId: scenario.id,
    scenarioVersion: scenario.version,
    sourceFacilityId: xfer.sourceFacilityId,
    targetFacilityId: xfer.targetFacilityId,
    medicineId: xfer.medicineId,
    batchId: xfer.batchId,
    batchExpiryDate: xfer.batchExpiryDate,
    batchDaysUntilExpiry,
    transferUnits: xfer.transferUnits,
    unit: xfer.unit,
    status: 'dispatched',
    donorStockBeforeUnits,
    donorStockAfterUnits,
    donorProtectedReserveUnits: reserve,
    donorDaysOfCoverBefore: donorDemand && donorDemand > 0 ? roundTo(donorStockBeforeUnits / donorDemand, 1) : null,
    donorDaysOfCoverAfter: donorDemand && donorDemand > 0 ? roundTo(donorStockAfterUnits / donorDemand, 1) : null,
    recipientStockBeforeUnits,
    recipientStockAfterUnits,
    recipientDaysOfCoverBefore,
    recipientDaysOfCoverAfter,
    transitHours: xfer.transitHours,
    handlingBufferHours: xfer.handlingBufferHours,
    effectiveDeliveryDays,
    expectedReadyDate: xfer.expectedReadyDate,
    arrivalMarginBeforeStockoutDays,
    expiryRemainingDaysAfterHandling,
    routeMaxCapacityUnits: maxCap,
    routeRemainingCapacityBefore: maxCap,
    routeRemainingCapacityAfter: Math.max(0, maxCap - xfer.transferUnits),
    coldChainRequired: med?.storageRequirement === 'refrigerated',
    coldChainCompatible:
      med?.storageRequirement !== 'refrigerated' || Boolean(route?.supportsColdChain),
    transferCost: xfer.transferCost,
    currency: xfer.currency,
    wastagePreventedUnits: 0,
    cappedBy: 'recipient_gap',
    feasibilityScore: 70,
    scoreBreakdown: {
      totalScore: 70,
      urgencyScore: 70,
      expiryPreventionScore: 0,
      shelfLifeScore: 0,
      transitPenalty: 0,
    },
    eligibilityReasonCodes: [
      'EXACT_MEDICINE_MATCH',
      'DONOR_RESERVE_PRESERVED',
      'COLD_CHAIN_AND_STORAGE_VERIFIED',
      'ARRIVAL_BEFORE_STOCKOUT',
      'SHELF_LIFE_VERIFIED',
    ],
  };
}

function revalidateApprovedProposal(
  scenario: ScenarioDataset,
  proposal: TransferProposal,
  stockouts: ReturnType<typeof predictAllStockouts>,
  usedRouteCapacity: Map<string, number>,
  usedDonorOutbound: Map<string, number>,
  usedBatchUnits: Map<string, number>,
  policy: SupplyPolicyConfig,
): { readonly valid: true; readonly updated: TransferProposal } | { readonly valid: false; readonly reason: string } {
  const srcFac = scenario.facilities.find((f) => f.id === proposal.sourceFacilityId);
  const dstFac = scenario.facilities.find((f) => f.id === proposal.targetFacilityId);
  const med = scenario.medicines.find((m) => m.id === proposal.medicineId);
  if (!srcFac || !dstFac || !med || srcFac.id === dstFac.id) {
    return { valid: false, reason: 'Source facility, target facility, or medicine no longer exists.' };
  }
  const coldChainRequired = med.storageRequirement === 'refrigerated';
  if (coldChainRequired && !dstFac.hasColdChain) {
    return { valid: false, reason: 'Destination facility lacks required cold-chain storage.' };
  }
  const route = scenario.routes.find(
    (r) => r.fromFacilityId === srcFac.id && r.toFacilityId === dstFac.id,
  );
  if (!route) {
    return { valid: false, reason: 'Directed transport route is no longer available.' };
  }
  if (coldChainRequired && !route.supportsColdChain) {
    return { valid: false, reason: 'Transport route does not support cold-chain storage.' };
  }

  const routeKey = `${srcFac.id}->${dstFac.id}`;
  const priorRouteUsed = usedRouteCapacity.get(routeKey) ?? 0;
  if (priorRouteUsed + proposal.transferUnits > route.maxCapacityUnits) {
    return { valid: false, reason: 'Route capacity is exceeded by active or in-transit transfers.' };
  }

  const srcInv = scenario.inventory.find(
    (inv) => inv.facilityId === srcFac.id && inv.medicineId === med.id,
  );
  const dstInv = scenario.inventory.find(
    (inv) => inv.facilityId === dstFac.id && inv.medicineId === med.id,
  );
  if (!srcInv || !dstInv) {
    return { valid: false, reason: 'Source or destination inventory record is missing.' };
  }

  const srcBatch = srcInv.batches.find((b) => b.id === proposal.batchId);
  if (!srcBatch || srcBatch.medicineId !== med.id || srcBatch.expiryDate !== proposal.batchExpiryDate) {
    return { valid: false, reason: 'Source batch is no longer available or expiry metadata changed.' };
  }
  if (srcBatch.expiryDate === null) {
    return { valid: false, reason: 'Source batch expiry date is unknown.' };
  }
  const batchKey = `${srcFac.id}:${srcBatch.id}`;
  const priorBatchUsed = usedBatchUnits.get(batchKey) ?? 0;
  if (srcBatch.quantityUnits - priorBatchUsed < proposal.transferUnits) {
    return { valid: false, reason: 'Source batch no longer holds enough available units.' };
  }

  const effectiveDeliveryDays = roundTo((route.transitHours + policy.handlingBufferHours) / 24, 2);
  const daysUntilExpiry = daysBetweenIsoDates(scenario.referenceDate, srcBatch.expiryDate);
  const expiryRemainingDaysAfterHandling = roundTo(daysUntilExpiry - effectiveDeliveryDays, 2);
  if (daysUntilExpiry <= 0 || expiryRemainingDaysAfterHandling < policy.minPostHandlingShelfLifeDays - 1e-9) {
    return { valid: false, reason: 'Batch post-handling shelf life no longer meets the minimum threshold.' };
  }

  const srcStockout = stockouts.find(
    (s) => s.facilityId === srcFac.id && s.medicineId === med.id,
  );
  const reserve = srcStockout ? computeProtectedReserveUnits(srcStockout, med.leadTimeDays, policy) : null;
  const donorKey = `${srcFac.id}:${med.id}`;
  const priorDonorOut = usedDonorOutbound.get(donorKey) ?? 0;
  if (!srcStockout || reserve === null || srcStockout.usableStockUnits - priorDonorOut - proposal.transferUnits < reserve) {
    return { valid: false, reason: 'Donor protected reserve would be breached after recent scenario changes.' };
  }

  usedRouteCapacity.set(routeKey, priorRouteUsed + proposal.transferUnits);
  usedDonorOutbound.set(donorKey, priorDonorOut + proposal.transferUnits);
  usedBatchUnits.set(batchKey, priorBatchUsed + proposal.transferUnits);

  const dstStockout = stockouts.find(
    (s) => s.facilityId === dstFac.id && s.medicineId === med.id,
  );
  const donorStockBeforeUnits = srcStockout.usableStockUnits - priorDonorOut;
  const donorStockAfterUnits = donorStockBeforeUnits - proposal.transferUnits;
  const donorDemand = srcStockout.state === 'forecasted' ? srcStockout.forecastDailyDemand : null;
  const recipientStockBeforeUnits = dstStockout?.usableStockUnits ?? proposal.recipientStockBeforeUnits;
  const recipientStockAfterUnits = recipientStockBeforeUnits + proposal.transferUnits;
  const recipientDemand = dstStockout?.state === 'forecasted' ? dstStockout.forecastDailyDemand : 0;

  return {
    valid: true,
    updated: {
      ...proposal,
      scenarioVersion: scenario.version,
      batchDaysUntilExpiry: daysUntilExpiry,
      effectiveDeliveryDays,
      expectedReadyDate: addDaysToIsoDate(scenario.referenceDate, Math.ceil(effectiveDeliveryDays)),
      arrivalMarginBeforeStockoutDays:
        dstStockout?.state === 'forecasted'
          ? roundTo(dstStockout.effectiveDaysOfCover - effectiveDeliveryDays, 2)
          : proposal.arrivalMarginBeforeStockoutDays,
      expiryRemainingDaysAfterHandling,
      donorStockBeforeUnits,
      donorStockAfterUnits,
      donorProtectedReserveUnits: reserve,
      donorDaysOfCoverBefore: donorDemand && donorDemand > 0 ? roundTo(donorStockBeforeUnits / donorDemand, 1) : null,
      donorDaysOfCoverAfter: donorDemand && donorDemand > 0 ? roundTo(donorStockAfterUnits / donorDemand, 1) : null,
      recipientStockBeforeUnits,
      recipientStockAfterUnits,
      recipientDaysOfCoverBefore:
        recipientDemand > 0 ? roundTo(recipientStockBeforeUnits / recipientDemand, 1) : proposal.recipientDaysOfCoverBefore,
      recipientDaysOfCoverAfter:
        recipientDemand > 0 ? roundTo(recipientStockAfterUnits / recipientDemand, 1) : proposal.recipientDaysOfCoverAfter,
      routeRemainingCapacityBefore: route.maxCapacityUnits - priorRouteUsed,
      routeRemainingCapacityAfter: route.maxCapacityUnits - priorRouteUsed - proposal.transferUnits,
    },
  };
}

function reconcileCarriedProposals(
  scenario: ScenarioDataset,
  stockouts: ReturnType<typeof predictAllStockouts>,
  carriedProposals: readonly TransferProposal[],
  policy: SupplyPolicyConfig,
): {
  readonly activeForPlanning: readonly TransferProposal[];
  readonly preservedTerminalOrStale: readonly TransferProposal[];
} {
  const carriedById = new Map(carriedProposals.map((p) => [p.id, p]));
  const inTransit = scenario.inTransitTransfers ?? [];
  const inTransitIds = new Set(inTransit.map((t) => t.id));
  const usedRouteCapacity = new Map<string, number>();
  const usedDonorOutbound = new Map<string, number>();
  const usedBatchUnits = new Map<string, number>();

  const dispatchedProposals: TransferProposal[] = [];
  for (const xfer of inTransit) {
    const routeKey = `${xfer.sourceFacilityId}->${xfer.targetFacilityId}`;
    usedRouteCapacity.set(routeKey, (usedRouteCapacity.get(routeKey) ?? 0) + xfer.transferUnits);
    dispatchedProposals.push(
      buildProposalFromInTransit(scenario, xfer, stockouts, carriedById.get(xfer.id), policy),
    );
  }

  const approvedProposals: TransferProposal[] = [];
  const staleProposals: TransferProposal[] = [];
  const receivedProposals: TransferProposal[] = [];
  const rejectedProposals: TransferProposal[] = [];

  for (const p of carriedProposals) {
    if (inTransitIds.has(p.id)) continue;
    if (p.status === 'received') {
      receivedProposals.push(p);
      continue;
    }
    if (p.status === 'rejected' && p.scenarioVersion === scenario.version) {
      rejectedProposals.push(p);
      continue;
    }
    if (p.status === 'stale' && p.scenarioVersion === scenario.version) {
      staleProposals.push(p);
      continue;
    }
    if (p.status === 'approved') {
      const check = revalidateApprovedProposal(
        scenario,
        p,
        stockouts,
        usedRouteCapacity,
        usedDonorOutbound,
        usedBatchUnits,
        policy,
      );
      if (check.valid) {
        approvedProposals.push(check.updated);
      } else {
        staleProposals.push({
          ...p,
          status: 'stale',
          invalidationReason: check.reason,
        });
      }
      continue;
    }
    if (p.status === 'dispatched') {
      // Legacy in-memory dispatched without InTransitTransfer entry at same scenario version
      if (p.scenarioVersion === scenario.version) {
        dispatchedProposals.push(p);
      }
    }
  }

  return {
    activeForPlanning: [...approvedProposals, ...dispatchedProposals, ...rejectedProposals],
    preservedTerminalOrStale: [
      ...receivedProposals,
      ...dispatchedProposals,
      ...approvedProposals,
      ...rejectedProposals,
      ...staleProposals,
    ],
  };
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
  const reconciled = reconcileCarriedProposals(scenario, stockouts, carriedProposals, policy);
  const redistribution = generateRedistributionPlan(
    scenario,
    stockouts,
    expiry.summaries,
    policy,
    reconciled.activeForPlanning,
  );
  const currentProposals = mergeProposalsWithActive(
    reconciled.preservedTerminalOrStale,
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

function dispatchStockToTransit(scenario: ScenarioDataset, proposal: TransferProposal): ScenarioDataset {
  const nextInventory = scenario.inventory.map((rec) => {
    if (rec.medicineId !== proposal.medicineId || rec.facilityId !== proposal.sourceFacilityId) return rec;
    return {
      ...rec,
      batches: rec.batches.map((b) =>
        b.id === proposal.batchId ? { ...b, quantityUnits: b.quantityUnits - proposal.transferUnits } : b,
      ),
    };
  });

  const nextTransit: InTransitTransfer = {
    id: proposal.id,
    sourceFacilityId: proposal.sourceFacilityId,
    targetFacilityId: proposal.targetFacilityId,
    medicineId: proposal.medicineId,
    batchId: proposal.batchId,
    batchExpiryDate: proposal.batchExpiryDate,
    transferUnits: proposal.transferUnits,
    unit: proposal.unit,
    transitHours: proposal.transitHours,
    handlingBufferHours: proposal.handlingBufferHours,
    effectiveDeliveryDays: proposal.effectiveDeliveryDays,
    dispatchedDate: scenario.referenceDate,
    expectedReadyDate: proposal.expectedReadyDate,
    transferCost: proposal.transferCost,
    currency: proposal.currency,
  };

  return {
    ...scenario,
    inventory: nextInventory,
    inTransitTransfers: [...(scenario.inTransitTransfers ?? []), nextTransit],
  };
}

function receiveInTransitToDestination(scenario: ScenarioDataset, proposal: TransferProposal): ScenarioDataset {
  const nextInventory = scenario.inventory.map((rec) => {
    if (rec.medicineId !== proposal.medicineId || rec.facilityId !== proposal.targetFacilityId) return rec;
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
  });

  const remainingTransit = (scenario.inTransitTransfers ?? []).filter((t) => t.id !== proposal.id);
  return {
    ...scenario,
    version: scenario.version + 1,
    inventory: nextInventory,
    ...(remainingTransit.length > 0 ? { inTransitTransfers: remainingTransit } : { inTransitTransfers: undefined }),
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
    return {
      ok: true,
      idempotentNoOp: true,
      previousStatus: target.status,
      nextStatus: target.status,
      updatedProposal: evaluation.redistribution.proposals.find((p) => p.id === target.id) ?? target,
      proposals: evaluation.redistribution.proposals,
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
        ? {
            ...p,
            status: 'stale' as const,
            invalidationReason: p.invalidationReason ?? 'Scenario state changed since proposal was generated.',
          }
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

  if (action === 'approve' || action === 'reject') {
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

  if (action === 'dispatch') {
    const nextScenario = dispatchStockToTransit(scenario, target);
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
    const dispatchedProposal: TransferProposal = { ...target, status: 'dispatched' };
    const nextProposals = proposals.map((p) => (p.id === proposalId ? dispatchedProposal : p));
    const evaluation = recomputeNetworkState(nextScenario, policy, nextProposals);
    return {
      ok: true,
      idempotentNoOp: false,
      previousStatus: target.status,
      nextStatus: 'dispatched',
      updatedProposal: evaluation.redistribution.proposals.find((p) => p.id === proposalId) ?? dispatchedProposal,
      proposals: evaluation.redistribution.proposals,
      evaluation,
    };
  }

  const nextScenario =
    target.status === 'dispatched' && (scenario.inTransitTransfers ?? []).some((t) => t.id === target.id)
      ? receiveInTransitToDestination(scenario, target)
      : applyBatchMovement(scenario, target);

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

  const receivedProposal: TransferProposal = {
    ...target,
    status: 'received',
    scenarioVersion: nextScenario.version,
  };
  const carriedAfterReceive = proposals.map((p) => (p.id === proposalId ? receivedProposal : p));
  const evaluation = recomputeNetworkState(nextScenario, policy, carriedAfterReceive);

  return {
    ok: true,
    idempotentNoOp: false,
    previousStatus: target.status,
    nextStatus: 'received',
    updatedProposal: receivedProposal,
    proposals: evaluation.redistribution.proposals,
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
  const activeApproved = proposals.filter(
    (p) => p.scenarioVersion === scenario.version && p.status === 'approved',
  );
  if (activeApproved.length === 0) return true;

  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const outboundByDonor = new Map<string, number>();
  const allocatedByBatch = new Map<string, number>();

  for (const p of activeApproved) {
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
 * Recomputes proposals from scenario batches and verified in-transit stock; never trusts stored proposal quantities or routes.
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

      if (
        override.status === 'dispatched' &&
        (evaluation.scenario.inTransitTransfers ?? []).some((t) => t.id === override.id)
      ) {
        continue;
      }

      const actions: readonly TransferAction[] =
        override.status === 'dispatched' ? ['approve', 'dispatch'] : [override.status === 'approved' ? 'approve' : 'reject'];

      for (const action of actions) {
        const res = applyTransferAction(evaluation.scenario, workingProposals, override.id, action, policy);
        if (!res.ok) {
          return { ok: false, reason: res.message };
        }
        evaluation = res.evaluation;
        workingProposals = res.proposals;
      }
    }

    if (!verifyCommittedAggregateConstraints(evaluation.scenario, evaluation.redistribution.proposals, policy)) {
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
