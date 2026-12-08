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

  it('retains prior received transfer records across subsequent receipts for audit trail and idempotency', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const medXProposal = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    const app1 = applyTransferAction(initial.scenario, initial.redistribution.proposals, medXProposal.id, 'approve');
    if (!app1.ok) return;
    const rec1 = applyTransferAction(app1.evaluation.scenario, app1.proposals, medXProposal.id, 'receive');
    expect(rec1.ok).toBe(true);
    if (!rec1.ok) return;

    const nextProposed = rec1.proposals.find((p) => p.status === 'proposed')!;
    const app2 = applyTransferAction(rec1.evaluation.scenario, rec1.proposals, nextProposed.id, 'approve');
    if (!app2.ok) return;
    const rec2 = applyTransferAction(app2.evaluation.scenario, app2.proposals, nextProposed.id, 'receive');
    expect(rec2.ok).toBe(true);
    if (!rec2.ok) return;

    expect(rec2.proposals.some((p) => p.id === medXProposal.id && p.status === 'received')).toBe(true);
    expect(rec2.proposals.some((p) => p.id === nextProposed.id && p.status === 'received')).toBe(true);

    const retryFirst = applyTransferAction(rec2.evaluation.scenario, rec2.proposals, medXProposal.id, 'receive');
    expect(retryFirst.ok).toBe(true);
    if (retryFirst.ok) expect(retryFirst.idempotentNoOp).toBe(true);
  });

  it('frees donor surplus for secondary recipients when primary proposal is rejected and preserves terminal status across version bumps', () => {
    const scenario: ScenarioDataset = {
      id: 'reject-reallocate',
      name: 'Reject Reallocation Test (Simulated)',
      isSimulated: true,
      referenceDate: '2026-01-15',
      currency: 'USD',
      version: 1,
      facilities: [
        { id: 'FAC-DON', name: 'Donor (Simulated)', region: 'North', hasColdChain: true },
        { id: 'FAC-R1', name: 'Recipient 1 (Simulated)', region: 'South', hasColdChain: true },
        { id: 'FAC-R2', name: 'Recipient 2 (Simulated)', region: 'East', hasColdChain: true },
      ],
      medicines: [
        {
          id: 'MED-T',
          name: 'Test Vial (Simulated)',
          strength: '1 g',
          dosageForm: 'Vial',
          unit: 'vials',
          storageRequirement: 'ambient',
          leadTimeDays: 5,
          unitCost: 10,
        },
      ],
      routes: [
        { fromFacilityId: 'FAC-DON', toFacilityId: 'FAC-R1', transitHours: 6, maxCapacityUnits: 100, supportsColdChain: true, transferCost: 10 },
        { fromFacilityId: 'FAC-DON', toFacilityId: 'FAC-R2', transitHours: 6, maxCapacityUnits: 100, supportsColdChain: true, transferCost: 10 },
      ],
      inventory: [
        {
          facilityId: 'FAC-DON',
          medicineId: 'MED-T',
          consumptionHistory: [1, 1, 1, 1, 1, 1, 1],
          batches: [{ id: 'B-DON-1', medicineId: 'MED-T', quantityUnits: 32, expiryDate: '2026-03-01' }],
          incomingReceipts: [],
        },
        {
          facilityId: 'FAC-R1',
          medicineId: 'MED-T',
          consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
          batches: [{ id: 'B-R1', medicineId: 'MED-T', quantityUnits: 6, expiryDate: '2026-03-01' }],
          incomingReceipts: [],
        },
        {
          facilityId: 'FAC-R2',
          medicineId: 'MED-T',
          consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
          batches: [{ id: 'B-R2', medicineId: 'MED-T', quantityUnits: 8, expiryDate: '2026-03-01' }],
          incomingReceipts: [],
        },
      ],
    };

    const initial = recomputeNetworkState(scenario, DEFAULT_SUPPLY_POLICY);
    expect(initial.redistribution.proposals).toHaveLength(1);
    const p1 = initial.redistribution.proposals[0]!;
    expect(p1.targetFacilityId).toBe('FAC-R1');
    expect(p1.transferUnits).toBe(20);

    // Rejecting P1 preserves P1 as rejected AND allows FAC-DON's 20u surplus to reallocate to FAC-R2
    const afterReject = applyTransferAction(initial.scenario, initial.redistribution.proposals, p1.id, 'reject');
    expect(afterReject.ok).toBe(true);
    if (!afterReject.ok) return;
    expect(afterReject.proposals.find((p) => p.id === p1.id)?.status).toBe('rejected');
    const p2 = afterReject.proposals.find((p) => p.targetFacilityId === 'FAC-R2');
    expect(p2).toBeDefined();
    expect(p2?.transferUnits).toBe(20);
    expect(p2?.status).toBe('proposed');

    // Approve + receive P2 (bumping scenario.version to 2), then verify terminal P1 stays rejected (not overwritten to stale)
    const app2 = applyTransferAction(afterReject.evaluation.scenario, afterReject.proposals, p2!.id, 'approve');
    if (!app2.ok) return;
    const rec2 = applyTransferAction(app2.evaluation.scenario, app2.proposals, p2!.id, 'receive');
    expect(rec2.ok).toBe(true);
    if (!rec2.ok) return;
    const illegalOnTerminal = applyTransferAction(rec2.evaluation.scenario, afterReject.proposals, p1.id, 'approve');
    expect(illegalOnTerminal.ok).toBe(false);
    if (!illegalOnTerminal.ok) {
      expect(illegalOnTerminal.code).toBe('ILLEGAL_STATUS_TRANSITION');
      expect(illegalOnTerminal.proposals.find((p) => p.id === p1.id)?.status).toBe('rejected');
    }
  });

  it('moves dispatched stock out of donor batch into inTransitTransfers, blocks double-allocation, and preserves in-transit transfers across another receipt', () => {
    const initial = recomputeNetworkState(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const pMedX = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-B' && p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X',
    )!;
    const pMedY = initial.redistribution.proposals.find(
      (p) => p.sourceFacilityId === 'FAC-A' && p.targetFacilityId === 'FAC-B' && p.medicineId === 'MED-Y',
    )!;

    const appX = applyTransferAction(initial.scenario, initial.redistribution.proposals, pMedX.id, 'approve');
    expect(appX.ok).toBe(true);
    if (!appX.ok) return;
    const appY = applyTransferAction(appX.evaluation.scenario, appX.proposals, pMedY.id, 'approve');
    expect(appY.ok).toBe(true);
    if (!appY.ok) return;

    const dispX = applyTransferAction(appY.evaluation.scenario, appY.proposals, pMedX.id, 'dispatch');
    expect(dispX.ok).toBe(true);
    if (!dispX.ok) return;

    // Donor BCH-B-X01 decremented from 60 -> 45 on dispatch; destination FAC-A still at 5; total network conserved via inTransitTransfers
    expect(verifyNetworkQuantityConservation(BENCHMARK_SCENARIO, dispX.evaluation.scenario)).toBe(true);
    expect(dispX.evaluation.scenario.inTransitTransfers).toHaveLength(1);
    expect(dispX.evaluation.scenario.inTransitTransfers?.[0]?.id).toBe(pMedX.id);
    const facBMedXAfterDispatch = dispX.evaluation.scenario.inventory.find(
      (r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-X',
    )!;
    expect(facBMedXAfterDispatch.batches.find((b) => b.id === 'BCH-B-X01')?.quantityUnits).toBe(45);
    expect(
      dispX.evaluation.stockouts.find((s) => s.facilityId === 'FAC-B' && s.medicineId === 'MED-X')?.usableStockUnits,
    ).toBe(85);
    expect(
      dispX.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')?.usableStockUnits,
    ).toBe(5);
    // FAC-B inventory position must not double-subtract dispatched stock (85 usable on-hand, 0 pending/approved outbound)
    const facBProc = dispX.evaluation.procurement.recommendations.find(
      (r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-X',
    )!;
    expect(facBProc.inventoryPosition.usableOnHandUnits).toBe(85);
    expect(facBProc.inventoryPosition.allocatedOutboundUnits).toBe(0);

    // Receiving a DIFFERENT transfer (MED-Y) must keep MED-X in dispatched transit
    const recY = applyTransferAction(dispX.evaluation.scenario, dispX.proposals, pMedY.id, 'receive');
    expect(recY.ok).toBe(true);
    if (!recY.ok) return;
    expect(recY.evaluation.scenario.inTransitTransfers).toHaveLength(1);
    const survivingX = recY.proposals.find((p) => p.id === pMedX.id);
    expect(survivingX?.status).toBe('dispatched');
    expect(
      recY.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')?.usableStockUnits,
    ).toBe(5);

    // Receiving MED-X completes transit once, removes inTransitTransfers, and conserves stock
    const finalRecX = applyTransferAction(recY.evaluation.scenario, recY.proposals, pMedX.id, 'receive');
    expect(finalRecX.ok).toBe(true);
    if (!finalRecX.ok) return;
    expect(finalRecX.evaluation.scenario.inTransitTransfers ?? []).toHaveLength(0);
    expect(verifyNetworkQuantityConservation(BENCHMARK_SCENARIO, finalRecX.evaluation.scenario)).toBe(true);
    expect(
      finalRecX.evaluation.stockouts.find((s) => s.facilityId === 'FAC-A' && s.medicineId === 'MED-X')?.usableStockUnits,
    ).toBe(20);
  });
});
