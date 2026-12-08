import type {
  Facility,
  Medicine,
  ScenarioDataset,
  StockoutResult,
  TransportRoute,
} from '@shared/contracts/domain';
import type { FacilityMedicineExpirySummary } from '@shared/contracts/expiry';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import type {
  CandidateRejection,
  RecipientRedistributionDiagnostic,
  RedistributionPlanResult,
  TransferProposal,
} from '@shared/contracts/redistribution';
import {
  computeDonorAvailableSurplus,
  type EligibleBatchCandidate,
  evaluateDonorCandidate,
  type MutableDonorState,
} from './redistributionConstraints';
import {
  buildDonorStates,
  buildProposalId,
  buildProposalRecord,
  buildRouteState,
  determineCapReason,
} from './redistributionState';

const RISK_PRIORITY: Record<'Critical' | 'Warning', number> = {
  Critical: 0,
  Warning: 1,
};

function allocateForRecipient(
  scenario: ScenarioDataset,
  recipient: Extract<StockoutResult, { state: 'forecasted' }>,
  targetFacility: Facility,
  targetMedicine: Medicine,
  donorMap: ReadonlyMap<string, MutableDonorState>,
  routeMap: ReadonlyMap<string, TransportRoute>,
  routeCapacityRemaining: Map<string, number>,
  existingActiveProposals: readonly TransferProposal[],
  policy: SupplyPolicyConfig,
): {
  readonly proposals: readonly TransferProposal[];
  readonly rejections: readonly CandidateRejection[];
  readonly diagnostic: RecipientRedistributionDiagnostic | null;
} {
  const inTransitInbound = (scenario.inTransitTransfers ?? [])
    .filter((t) => t.targetFacilityId === recipient.facilityId && t.medicineId === recipient.medicineId);
  const inTransitIds = new Set(inTransitInbound.map((t) => t.id));
  const committedTransferInbound =
    inTransitInbound.reduce((sum, t) => sum + t.transferUnits, 0) +
    existingActiveProposals
      .filter(
        (p) =>
          (p.status === 'approved' || p.status === 'dispatched') &&
          !inTransitIds.has(p.id) &&
          p.targetFacilityId === recipient.facilityId &&
          p.medicineId === recipient.medicineId,
      )
      .reduce((sum, p) => sum + p.transferUnits, 0);

  const targetStockUnits = Math.ceil(
    recipient.forecastDailyDemand * (targetMedicine.leadTimeDays + policy.redistributionTargetBufferDays),
  );
  const startingEffectiveStock = recipient.usableStockUnits + recipient.countedInboundUnits + committedTransferInbound;
  const recipientGapUnits = Math.max(0, targetStockUnits - startingEffectiveStock);
  if (recipientGapUnits < policy.minTransferUnits) {
    return { proposals: [], rejections: [], diagnostic: null };
  }

  const candidateDonors = [...donorMap.values()]
    .filter((d) => d.medicineId === targetMedicine.id && d.facilityId !== targetFacility.id)
    .sort((a, b) => a.facilityId.localeCompare(b.facilityId));

  const eligibleOptions: EligibleBatchCandidate[] = [];
  const recipientRejections: CandidateRejection[] = [];

  for (const donor of candidateDonors) {
    const evalResult = evaluateDonorCandidate({
      donor,
      donorMedicine: targetMedicine,
      targetFacility,
      targetMedicine,
      recipientDaysOfCover: recipient.effectiveDaysOfCover,
      recipientGapUnits,
      routeMap,
      routeCapacityRemaining,
      policy,
    });
    eligibleOptions.push(...evalResult.eligibleOptions);
    recipientRejections.push(...evalResult.rejections);
  }

  // Policy: Wastage-prevention-weighted feasibility selection among constraint-verified safe candidates (FEFO tie-break).
  eligibleOptions.sort(
    (a, b) =>
      b.scoreBreakdown.totalScore - a.scoreBreakdown.totalScore ||
      (a.batchState.daysUntilExpiry ?? Number.POSITIVE_INFINITY) -
        (b.batchState.daysUntilExpiry ?? Number.POSITIVE_INFINITY) ||
      a.route.transitHours - b.route.transitHours ||
      a.donor.facilityId.localeCompare(b.donor.facilityId) ||
      a.batchState.batch.id.localeCompare(b.batchState.batch.id),
  );

  const rejectedProposalIds = new Set(
    existingActiveProposals
      .filter((p) => p.scenarioVersion === scenario.version && p.status === 'rejected')
      .map((p) => p.id),
  );
  const proposals: TransferProposal[] = [];
  let remainingGap = recipientGapUnits;
  let runningRecipientStock = startingEffectiveStock;

  for (const opt of eligibleOptions) {
    if (remainingGap < policy.minTransferUnits) break;
    const candidateId = buildProposalId(
      scenario.id,
      scenario.version,
      opt.donor.facilityId,
      opt.route.toFacilityId,
      targetMedicine.id,
      opt.batchState.batch.id,
    );
    if (rejectedProposalIds.has(candidateId)) continue;

    const donorSurplus = computeDonorAvailableSurplus(opt.donor);
    const routeCap = routeCapacityRemaining.get(opt.routeKey) ?? 0;
    const batchQty = opt.batchState.remainingUnits;
    if (donorSurplus < policy.minTransferUnits || batchQty < policy.minTransferUnits || routeCap < policy.minTransferUnits) {
      continue;
    }

    const transferUnits = Math.min(remainingGap, donorSurplus, batchQty, routeCap);
    if (transferUnits < policy.minTransferUnits) continue;

    const donorStockBefore = opt.donor.usableStockUnits - opt.donor.allocatedOutboundUnits;
    const cappedBy = determineCapReason(transferUnits, remainingGap, donorSurplus, batchQty, routeCap);
    const wastagePreventedUnits = Math.min(transferUnits, opt.batchState.atRiskRemainingUnits);

    proposals.push(
      buildProposalRecord(
        scenario,
        opt,
        targetMedicine,
        transferUnits,
        wastagePreventedUnits,
        cappedBy,
        runningRecipientStock,
        recipient.forecastDailyDemand,
        routeCap,
        donorStockBefore,
        policy,
      ),
    );

    remainingGap -= transferUnits;
    runningRecipientStock += transferUnits;
    opt.donor.allocatedOutboundUnits += transferUnits;
    opt.batchState.remainingUnits -= transferUnits;
    opt.batchState.atRiskRemainingUnits -= wastagePreventedUnits;
    routeCapacityRemaining.set(opt.routeKey, routeCap - transferUnits);
  }

  return {
    proposals,
    rejections: recipientRejections,
    diagnostic: {
      targetFacilityId: recipient.facilityId,
      medicineId: recipient.medicineId,
      recipientGapUnits,
      allocatedUnits: recipientGapUnits - remainingGap,
      unmetGapUnits: remainingGap,
      proposalIds: proposals.map((p) => p.id),
      rejections: recipientRejections,
    },
  };
}

export function generateRedistributionPlan(
  scenario: ScenarioDataset,
  stockouts: readonly StockoutResult[],
  expirySummaries: readonly FacilityMedicineExpirySummary[],
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
  existingActiveProposals: readonly TransferProposal[] = [],
): RedistributionPlanResult {
  const facilityMap = new Map<string, Facility>(scenario.facilities.map((f) => [f.id, f]));
  const medicineMap = new Map<string, Medicine>(scenario.medicines.map((m) => [m.id, m]));
  const donorMap = buildDonorStates(scenario, stockouts, expirySummaries, policy, existingActiveProposals);
  const { routeMap, routeCapacityRemaining } = buildRouteState(
    scenario.routes,
    existingActiveProposals,
    scenario.inTransitTransfers ?? [],
  );

  const atRiskRecipients = stockouts
    .filter((s): s is Extract<StockoutResult, { state: 'forecasted' }> => s.state === 'forecasted' && s.isAtRisk)
    .sort((a, b) => {
      const aTier = a.riskLevel === 'Critical' ? RISK_PRIORITY.Critical : RISK_PRIORITY.Warning;
      const bTier = b.riskLevel === 'Critical' ? RISK_PRIORITY.Critical : RISK_PRIORITY.Warning;
      if (aTier !== bTier) return aTier - bTier;
      if (a.effectiveDaysOfCover !== b.effectiveDaysOfCover) return a.effectiveDaysOfCover - b.effectiveDaysOfCover;
      return a.facilityId.localeCompare(b.facilityId) || a.medicineId.localeCompare(b.medicineId);
    });

  const proposals: TransferProposal[] = [];
  const allRejections: CandidateRejection[] = [];
  const recipientDiagnostics: RecipientRedistributionDiagnostic[] = [];

  for (const recipient of atRiskRecipients) {
    const targetFacility = facilityMap.get(recipient.facilityId);
    const targetMedicine = medicineMap.get(recipient.medicineId);
    if (!targetFacility || !targetMedicine) {
      throw new RangeError(`Missing facility or medicine for recipient '${recipient.facilityId}:${recipient.medicineId}'.`);
    }
    const res = allocateForRecipient(
      scenario,
      recipient,
      targetFacility,
      targetMedicine,
      donorMap,
      routeMap,
      routeCapacityRemaining,
      existingActiveProposals,
      policy,
    );
    proposals.push(...res.proposals);
    allRejections.push(...res.rejections);
    if (res.diagnostic) recipientDiagnostics.push(res.diagnostic);
  }

  return { proposals, rejections: allRejections, recipientDiagnostics };
}
