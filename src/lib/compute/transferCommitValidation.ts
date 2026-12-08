import type { ScenarioDataset } from '@shared/contracts/domain';
import type { TransferTransitionErrorCode } from '@shared/contracts/lifecycle';
import type { SupplyPolicyConfig } from '@shared/contracts/policy';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { daysBetweenIsoDates } from './assertions';
import { computeProtectedReserveUnits } from './redistributionConstraints';
import { predictStockout } from './stockoutEngine';

export interface CommitCheckResult {
  readonly ok: true;
}

export interface CommitCheckFailure {
  readonly ok: false;
  readonly code: TransferTransitionErrorCode;
  readonly message: string;
}

function sumMedicineInventory(scenario: ScenarioDataset): Map<string, number> {
  const totals = new Map<string, number>();
  for (const rec of scenario.inventory) {
    const sum = rec.batches.reduce((s, b) => s + b.quantityUnits, 0);
    totals.set(rec.medicineId, (totals.get(rec.medicineId) ?? 0) + sum);
  }
  for (const xfer of scenario.inTransitTransfers ?? []) {
    totals.set(xfer.medicineId, (totals.get(xfer.medicineId) ?? 0) + xfer.transferUnits);
  }
  return totals;
}

export function verifyNetworkQuantityConservation(
  before: ScenarioDataset,
  after: ScenarioDataset,
): boolean {
  const beforeTotals = sumMedicineInventory(before);
  const afterTotals = sumMedicineInventory(after);
  if (beforeTotals.size !== afterTotals.size) return false;
  for (const [medId, total] of beforeTotals) {
    if (afterTotals.get(medId) !== total) return false;
  }
  return true;
}

function validateCommonProposalRoute(
  scenario: ScenarioDataset,
  proposal: TransferProposal,
) {
  const srcFac = scenario.facilities.find((f) => f.id === proposal.sourceFacilityId);
  const dstFac = scenario.facilities.find((f) => f.id === proposal.targetFacilityId);
  const med = scenario.medicines.find((m) => m.id === proposal.medicineId);
  if (!srcFac || !dstFac || !med || srcFac.id === dstFac.id) {
    return { ok: false as const, code: 'CONSTRAINT_VIOLATION' as const, message: 'Invalid source, target, or medicine reference.' };
  }
  if (proposal.unit !== med.unit || proposal.coldChainRequired !== (med.storageRequirement === 'refrigerated')) {
    return { ok: false as const, code: 'CONSTRAINT_VIOLATION' as const, message: 'Proposal medicine identity metadata mismatch.' };
  }
  if (med.storageRequirement === 'refrigerated' && !dstFac.hasColdChain) {
    return { ok: false as const, code: 'CONSTRAINT_VIOLATION' as const, message: 'Destination facility lacks cold-chain storage.' };
  }

  const route = scenario.routes.find(
    (r) => r.fromFacilityId === srcFac.id && r.toFacilityId === dstFac.id,
  );
  if (!route) {
    return { ok: false as const, code: 'CONSTRAINT_VIOLATION' as const, message: 'Directed route does not exist.' };
  }
  if (med.storageRequirement === 'refrigerated' && !route.supportsColdChain) {
    return { ok: false as const, code: 'CONSTRAINT_VIOLATION' as const, message: 'Route does not support cold-chain transport.' };
  }
  if (proposal.transferUnits > route.maxCapacityUnits) {
    return { ok: false as const, code: 'CONSTRAINT_VIOLATION' as const, message: 'Transfer quantity exceeds route capacity.' };
  }

  const srcInv = scenario.inventory.find(
    (inv) => inv.facilityId === srcFac.id && inv.medicineId === med.id,
  );
  const dstInv = scenario.inventory.find(
    (inv) => inv.facilityId === dstFac.id && inv.medicineId === med.id,
  );
  if (!srcInv || !dstInv) {
    return { ok: false as const, code: 'CONSTRAINT_VIOLATION' as const, message: 'Missing inventory record for source or destination.' };
  }

  return { ok: true as const, med, route, srcInv, dstInv };
}

export function validateProposalForCommit(
  scenario: ScenarioDataset,
  proposal: TransferProposal,
  policy: SupplyPolicyConfig,
): CommitCheckResult | CommitCheckFailure {
  if (proposal.scenarioId !== scenario.id || proposal.scenarioVersion !== scenario.version) {
    return {
      ok: false,
      code: 'STALE_PROPOSAL_VERSION',
      message: 'Proposal was calculated against an outdated scenario version.',
    };
  }
  if (!Number.isInteger(proposal.transferUnits) || proposal.transferUnits < policy.minTransferUnits) {
    return {
      ok: false,
      code: 'CONSTRAINT_VIOLATION',
      message: 'Transfer quantity must be a positive integer meeting minimum transfer policy.',
    };
  }

  const common = validateCommonProposalRoute(scenario, proposal);
  if (!common.ok) return common;
  const { med, route, srcInv, dstInv } = common;

  if (proposal.status === 'dispatched') {
    const transit = (scenario.inTransitTransfers ?? []).find((t) => t.id === proposal.id);
    if (
      !transit ||
      transit.sourceFacilityId !== proposal.sourceFacilityId ||
      transit.targetFacilityId !== proposal.targetFacilityId ||
      transit.medicineId !== proposal.medicineId ||
      transit.batchId !== proposal.batchId ||
      transit.batchExpiryDate !== proposal.batchExpiryDate ||
      transit.transferUnits !== proposal.transferUnits
    ) {
      return { ok: false, code: 'BATCH_PROVENANCE_CONFLICT', message: 'Matching in-transit dispatch record was not found or mismatched.' };
    }
    const existingDstBatch = dstInv.batches.find((b) => b.id === transit.batchId);
    if (
      existingDstBatch &&
      (existingDstBatch.expiryDate !== transit.batchExpiryDate || existingDstBatch.medicineId !== transit.medicineId)
    ) {
      return {
        ok: false,
        code: 'BATCH_PROVENANCE_CONFLICT',
        message: 'Destination already holds a conflicting batch with the same ID.',
      };
    }
    return { ok: true };
  }

  const srcBatch = srcInv.batches.find((b) => b.id === proposal.batchId);
  if (!srcBatch || srcBatch.medicineId !== med.id || srcBatch.expiryDate !== proposal.batchExpiryDate) {
    return { ok: false, code: 'BATCH_PROVENANCE_CONFLICT', message: 'Source batch identity or expiry mismatch.' };
  }
  if (srcBatch.expiryDate === null) {
    return { ok: false, code: 'CONSTRAINT_VIOLATION', message: 'Source batch has unknown expiry date.' };
  }
  const daysUntilExpiry = daysBetweenIsoDates(scenario.referenceDate, srcBatch.expiryDate);
  const effectiveDeliveryDays = (route.transitHours + policy.handlingBufferHours) / 24;
  if (daysUntilExpiry <= 0 || daysUntilExpiry - effectiveDeliveryDays < policy.minPostHandlingShelfLifeDays - 1e-9) {
    return { ok: false, code: 'CONSTRAINT_VIOLATION', message: 'Source batch fails expiry or post-handling shelf life.' };
  }
  if (srcBatch.quantityUnits < proposal.transferUnits) {
    return { ok: false, code: 'CONSTRAINT_VIOLATION', message: 'Source batch has insufficient units.' };
  }

  const srcStockout = predictStockout(srcInv, med, scenario.referenceDate, policy);
  const reserve = computeProtectedReserveUnits(srcStockout, med.leadTimeDays, policy);
  if (reserve === null || srcStockout.usableStockUnits - proposal.transferUnits < reserve) {
    return { ok: false, code: 'CONSTRAINT_VIOLATION', message: 'Transfer would breach donor protected reserve.' };
  }

  const existingDstBatch = dstInv.batches.find((b) => b.id === srcBatch.id);
  if (
    existingDstBatch &&
    (existingDstBatch.expiryDate !== srcBatch.expiryDate || existingDstBatch.medicineId !== srcBatch.medicineId)
  ) {
    return {
      ok: false,
      code: 'BATCH_PROVENANCE_CONFLICT',
      message: 'Destination already holds a conflicting batch with the same ID.',
    };
  }

  return { ok: true };
}
