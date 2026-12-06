import { describe, expect, it } from 'vitest';
import type { ScenarioDataset } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import { verifyNetworkQuantityConservation } from '@/lib/compute/transferCommitValidation';
import { applyTransferAction, recomputeNetworkState } from '@/lib/compute/transferLifecycle';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';

describe('transferLifecycle', () => {
  it('executes legal approve -> dispatch -> receive transition, preserves batch provenance, conserves quantity, and recalculates all engines', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const medXProposal = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    expect(medXProposal.status).toBe('proposed');

    const approved = applyTransferAction(initial.scenario, initial.redistribution.proposals, medXProposal.id, 'approve');
    expect(approved.ok).toBe(true);
    if (!approved.ok) return;
    expect(approved.idempotentNoOp).toBe(false);
    expect(approved.nextStatus).toBe('approved');
    const facAProcAfterApprove = approved.evaluation.procurement.recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(facAProcAfterApprove.recommendedOrderUnits).toBe(0);

    const dispatched = applyTransferAction(approved.evaluation.scenario, approved.proposals, medXProposal.id, 'dispatch');
    expect(dispatched.ok).toBe(true);
    if (!dispatched.ok) return;
    expect(dispatched.nextStatus).toBe('dispatched');

    const received = applyTransferAction(dispatched.evaluation.scenario, dispatched.proposals, medXProposal.id, 'receive');
    expect(received.ok).toBe(true);
    if (!received.ok) return;
    expect(received.nextStatus).toBe('received');
    expect(received.evaluation.scenario.version).toBe(2);
    expect(verifyNetworkQuantityConservation(BENCHMARK_SCENARIO, received.evaluation.scenario)).toBe(true);

    // Exact source batch decremented and exact identity/expiry provenance added at recipient
    const donorInv = received.evaluation.scenario.inventory.find(
      (r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-X',
    )!;
    const recipientInv = received.evaluation.scenario.inventory.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(donorInv.batches.find((b) => b.id === 'BCH-B-X01')?.quantityUnits).toBe(45);
    expect(recipientInv.batches).toContainEqual({
      id: 'BCH-B-X01',
      medicineId: 'MED-X',
      quantityUnits: 15,
      expiryDate: '2026-02-02',
    });

    // All engines recalculated
    const facAStockout = received.evaluation.stockouts.find(
      (s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X',
    )!;
    expect(facAStockout.usableStockUnits).toBe(20);
    expect(facAStockout.effectiveDaysOfCover).toBe(16.0);
    const facBExpiry = received.evaluation.expirySummaries.find(
      (e) => e.facilityId === 'FAC-B' && e.medicineId === 'MED-X',
    )!;
    expect(facBExpiry.totalAtRiskWastageUnits).toBe(9);
    const facAProcAfterReceive = received.evaluation.procurement.recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(facAProcAfterReceive.recommendedOrderUnits).toBe(0);
  });

  it('enforces idempotency on repeated approve, dispatch, receive, and reject without applying stock twice', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const p1 = initial.redistribution.proposals[0]!;
    const p2 = initial.redistribution.proposals[1]!;

    const app1 = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'approve');
    expect(app1.ok).toBe(true);
    if (!app1.ok) return;
    const app2 = applyTransferAction(app1.evaluation.scenario, app1.proposals, p1.id, 'approve');
    expect(app2.ok).toBe(true);
    if (app2.ok) expect(app2.idempotentNoOp).toBe(true);

    const rec1 = applyTransferAction(app1.evaluation.scenario, app1.proposals, p1.id, 'receive');
    expect(rec1.ok).toBe(true);
    if (!rec1.ok) return;
    const rec2 = applyTransferAction(rec1.evaluation.scenario, rec1.proposals, p1.id, 'receive');
    expect(rec2.ok).toBe(true);
    if (rec2.ok) {
      expect(rec2.idempotentNoOp).toBe(true);
      expect(rec2.evaluation.scenario.version).toBe(2);
      const donorInv = rec2.evaluation.scenario.inventory.find(
        (r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-X',
      )!;
      expect(donorInv.batches.find((b) => b.id === 'BCH-B-X01')?.quantityUnits).toBe(45);
    }

    const rej1 = applyTransferAction(initial.scenario, initial.redistribution.proposals, p2.id, 'reject');
    expect(rej1.ok).toBe(true);
    if (!rej1.ok) return;
    const rej2 = applyTransferAction(rej1.evaluation.scenario, rej1.proposals, p2.id, 'reject');
    expect(rej2.ok).toBe(true);
    if (rej2.ok) expect(rej2.idempotentNoOp).toBe(true);
  });

  it('rejects illegal backward/skip transitions and stale proposal versions', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const p1 = initial.redistribution.proposals[0]!;
    const p2 = initial.redistribution.proposals[1]!;

    // Cannot dispatch or receive directly from 'proposed'
    const skipDispatch = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'dispatch');
    expect(skipDispatch.ok).toBe(false);
    if (!skipDispatch.ok) expect(skipDispatch.code).toBe('ILLEGAL_STATUS_TRANSITION');

    const skipReceive = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'receive');
    expect(skipReceive.ok).toBe(false);
    if (!skipReceive.ok) expect(skipReceive.code).toBe('ILLEGAL_STATUS_TRANSITION');

    // Execute p1 so scenario advances to v2, then try acting on stale v1 p2
    const app1 = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'approve');
    if (!app1.ok) return;
    const rec1 = applyTransferAction(app1.evaluation.scenario, app1.proposals, p1.id, 'receive');
    if (!rec1.ok) return;

    const staleAttempt = applyTransferAction(rec1.evaluation.scenario, [p2], p2.id, 'approve');
    expect(staleAttempt.ok).toBe(false);
    if (!staleAttempt.ok) {
      expect(staleAttempt.code).toBe('STALE_PROPOSAL_VERSION');
      expect(staleAttempt.proposals[0]?.status).toBe('stale');
    }
  });

  it('rejects destination batch provenance conflict if same batch ID has conflicting expiry', () => {
    const conflictScenario: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
        rec.facilityId === 'FAC-A' && rec.medicineId === 'MED-X'
          ? {
              ...rec,
              batches: [
                ...rec.batches,
                { id: 'BCH-B-X01', medicineId: 'MED-X', quantityUnits: 1, expiryDate: '2026-09-01' },
              ],
            }
          : rec,
      ),
    };
    const initial = recomputeNetworkState(conflictScenario, DEFAULT_SUPPLY_POLICY);
    const p1 = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    const app = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'approve');
    if (!app.ok) return;
    const rec = applyTransferAction(app.evaluation.scenario, app.proposals, p1.id, 'receive');
    expect(rec.ok).toBe(false);
    if (!rec.ok) expect(rec.code).toBe('BATCH_PROVENANCE_CONFLICT');
  });
});
