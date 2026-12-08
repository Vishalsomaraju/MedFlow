import { describe, expect, it } from 'vitest';
import type { ScenarioDataset } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import { analyzeAllExpiryRisks } from '@/lib/compute/expiryEngine';
import {
  buildProcurementPlan,
  computeReorderPointUnits,
  computeTargetStockUnits,
} from '@/lib/compute/procurementEngine';
import { generateRedistributionPlan } from '@/lib/compute/redistributionEngine';
import { predictAllStockouts } from '@/lib/compute/stockoutEngine';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';

function makeFacAMedXScenario(
  incomingReceipts: ScenarioDataset['inventory'][number]['incomingReceipts'],
): ScenarioDataset {
  return {
    ...BENCHMARK_SCENARIO,
    inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
      rec.facilityId === 'FAC-A' && rec.medicineId === 'MED-X'
        ? { ...rec, incomingReceipts }
        : rec,
    ),
  };
}

describe('procurementEngine & time-phased projection (Priority Two)', () => {
  it('computes ROP and target stock accurately without EOQ mislabelling', () => {
    expect(computeReorderPointUnits(1.25, 6, DEFAULT_SUPPLY_POLICY)).toBe(14);
    expect(computeTargetStockUnits(1.25, 6, DEFAULT_SUPPLY_POLICY)).toBe(34);
    expect(computeReorderPointUnits(3.0, 7, DEFAULT_SUPPLY_POLICY)).toBe(36);
    expect(computeTargetStockUnits(3.0, 7, DEFAULT_SUPPLY_POLICY)).toBe(84);
  });

  it('excludes pending proposals from guaranteed inbound supply and recalculates when approved', () => {
    const stockouts = predictAllStockouts(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const { summaries } = analyzeAllExpiryRisks(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const redPlan = generateRedistributionPlan(BENCHMARK_SCENARIO, stockouts, summaries, DEFAULT_SUPPLY_POLICY);

    const beforeApproval = buildProcurementPlan(BENCHMARK_SCENARIO, stockouts, redPlan.proposals, DEFAULT_SUPPLY_POLICY);
    const facAMedXBefore = beforeApproval.recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(facAMedXBefore.inventoryPosition.preStockoutPositionUnits).toBe(5);
    expect(facAMedXBefore.inventoryPosition.inventoryPositionUnits).toBe(5);
    expect(facAMedXBefore.inventoryPosition.pendingProposalsExcludedUnits).toBe(15);
    expect(facAMedXBefore.reorderPointUnits).toBe(14);
    expect(facAMedXBefore.targetStockUnits).toBe(34);
    expect(facAMedXBefore.recommendedOrderUnits).toBe(29);
    expect(facAMedXBefore.bridgeShortage.required).toBe(true);
    expect(facAMedXBefore.bridgeShortage.bridgeUnits).toBe(3); // ceil((6 - 4) * 1.25)
    expect(facAMedXBefore.estimatedOrderCost).toBe(812);
    expect(facAMedXBefore.urgency).toBe('Critical');
    expect(facAMedXBefore.reasonCodes).toContain('PENDING_PROPOSALS_EXCLUDED');
    expect(facAMedXBefore.assumptions.replenishmentMethod).toBe('target_stock_horizon');
    expect(JSON.stringify(beforeApproval).toLowerCase()).not.toContain('eoq');

    const facBMedZBefore = beforeApproval.recommendations.find(
      (r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-Z',
    )!;
    expect(facBMedZBefore.recommendedOrderUnits).toBe(69);

    const approvedProposals = redPlan.proposals.map((p) => ({ ...p, status: 'approved' as const }));
    const afterApproval = buildProcurementPlan(BENCHMARK_SCENARIO, stockouts, approvedProposals, DEFAULT_SUPPLY_POLICY);
    const facAMedXAfter = afterApproval.recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(facAMedXAfter.inventoryPosition.approvedTransfersBeforeStockoutUnits).toBe(15);
    expect(facAMedXAfter.inventoryPosition.preStockoutPositionUnits).toBe(20);
    expect(facAMedXAfter.inventoryPosition.inventoryPositionUnits).toBe(20);
    expect(facAMedXAfter.bridgeShortage.required).toBe(false);
    expect(facAMedXAfter.recommendedOrderUnits).toBe(0);
    expect(facAMedXAfter.needsReorder).toBe(false);

    const facBMedZAfter = afterApproval.recommendations.find(
      (r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-Z',
    )!;
    expect(facBMedZAfter.inventoryPosition.inventoryPositionUnits).toBe(35);
    expect(facBMedZAfter.recommendedOrderUnits).toBe(49);
  });

  it('handles day-3 before stockout, exact day-4 boundary, day-5 after stockout before lead time, and day-10/day-30 receipts without double-counting', () => {
    // 1. Receipt before stockout (Day 3 < 4.0d cover): extends pre-stockout cover, zero bridge shortage, zero order
    const day3Scenario = makeFacAMedXScenario([
      { id: 'R-DAY3', medicineId: 'MED-X', quantityUnits: 30, expectedArrivalDate: '2026-01-18', status: 'committed' },
    ]);
    const day3Rec = buildProcurementPlan(day3Scenario, predictAllStockouts(day3Scenario), []).recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(day3Rec.inventoryPosition.committedReceiptsBeforeStockoutUnits).toBe(30);
    expect(day3Rec.inventoryPosition.committedReceiptsAfterStockoutUnits).toBe(0);
    expect(day3Rec.inventoryPosition.preStockoutPositionUnits).toBe(35);
    expect(day3Rec.bridgeShortage.required).toBe(false);
    expect(day3Rec.recommendedOrderUnits).toBe(0);
    expect(day3Rec.urgency).toBe('Healthy');

    // 2. Receipt exactly at projected stockout boundary (Day 4 == 4.0d): NOT counted as strictly before stockout, boundary noted, 0d gap
    const day4Scenario = makeFacAMedXScenario([
      { id: 'R-DAY4', medicineId: 'MED-X', quantityUnits: 30, expectedArrivalDate: '2026-01-19', status: 'committed' },
    ]);
    const day4Rec = buildProcurementPlan(day4Scenario, predictAllStockouts(day4Scenario), []).recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(day4Rec.inventoryPosition.committedReceiptsBeforeStockoutUnits).toBe(0);
    expect(day4Rec.inventoryPosition.committedReceiptsAfterStockoutUnits).toBe(30);
    expect(day4Rec.inventoryPosition.preStockoutPositionUnits).toBe(5);
    expect(day4Rec.inventoryPosition.inventoryPositionUnits).toBe(35);
    expect(day4Rec.bridgeShortage.boundaryArrivalAtStockout).toBe(true);
    expect(day4Rec.bridgeShortage.bridgeUnits).toBe(0);
    expect(day4Rec.reasonCodes).toContain('RECEIPT_AT_STOCKOUT_BOUNDARY');
    expect(day4Rec.recommendedOrderUnits).toBe(0);

    // 3. Canonical bug reproduction: usable=5 (4.0d), demand=1.25, leadTime=6d, committed 30u arriving Day 5 (between stockout and lead time)
    const day5Scenario = makeFacAMedXScenario([
      { id: 'R-DAY5', medicineId: 'MED-X', quantityUnits: 30, expectedArrivalDate: '2026-01-20', status: 'committed' },
    ]);
    const day5Rec = buildProcurementPlan(day5Scenario, predictAllStockouts(day5Scenario), []).recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(day5Rec.inventoryPosition.preStockoutPositionUnits).toBe(5); // Day 5 receipt is NOT available on Day 4
    expect(day5Rec.inventoryPosition.committedReceiptsBeforeStockoutUnits).toBe(0);
    expect(day5Rec.inventoryPosition.committedReceiptsAfterStockoutUnits).toBe(30);
    expect(day5Rec.inventoryPosition.inventoryPositionUnits).toBe(35); // Long-term target-stock horizon satisfied
    expect(day5Rec.recommendedOrderUnits).toBe(0);
    expect(day5Rec.bridgeShortage.required).toBe(true);
    expect(day5Rec.bridgeShortage.bridgeUnits).toBe(2); // ceil((5 - 4) * 1.25)
    expect(day5Rec.urgency).toBe('Critical');
    expect(day5Rec.reasonCodes).toContain('BRIDGE_SHORTAGE_REQUIRED');

    // 4. Receipt after supplier lead time (Day 10, within 27d horizon) vs beyond horizon (Day 45 > 27d)
    const day10Scenario = makeFacAMedXScenario([
      { id: 'R-DAY10', medicineId: 'MED-X', quantityUnits: 30, expectedArrivalDate: '2026-01-25', status: 'committed' },
    ]);
    const day10Rec = buildProcurementPlan(day10Scenario, predictAllStockouts(day10Scenario), []).recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(day10Rec.inventoryPosition.committedReceiptsAfterStockoutUnits).toBe(30);
    expect(day10Rec.bridgeShortage.required).toBe(true);
    expect(day10Rec.bridgeShortage.bridgeUnits).toBe(8); // ceil((10 - 4) * 1.25)

    const day45Scenario = makeFacAMedXScenario([
      { id: 'R-BEYOND-HORIZON', medicineId: 'MED-X', quantityUnits: 30, expectedArrivalDate: '2026-03-01', status: 'committed' },
    ]);
    const day45Rec = buildProcurementPlan(day45Scenario, predictAllStockouts(day45Scenario), []).recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(day45Rec.inventoryPosition.committedReceiptsAfterStockoutUnits).toBe(0);
    expect(day45Rec.inventoryPosition.inventoryPositionUnits).toBe(5);
    expect(day45Rec.recommendedOrderUnits).toBe(29);
  });

  it('handles multiple receipts chronologically, approved transfers arriving after stockout, outbound deductions, and zero/unknown demand without double-counting', () => {
    // Multiple chronological receipts: R1 on Day 3 (+5u extends cover 4.0 -> 8.0d), allowing R2 on Day 7 (< 8.0d) to also qualify pre-stockout, while R3 on Day 20 (> 16d) is after stockout within 27d horizon
    const multiScenario = makeFacAMedXScenario([
      { id: 'R1', medicineId: 'MED-X', quantityUnits: 5, expectedArrivalDate: '2026-01-18', status: 'committed' },
      { id: 'R2', medicineId: 'MED-X', quantityUnits: 10, expectedArrivalDate: '2026-01-22', status: 'committed' },
      { id: 'R3', medicineId: 'MED-X', quantityUnits: 14, expectedArrivalDate: '2026-02-04', status: 'committed' },
    ]);
    const multiRec = buildProcurementPlan(multiScenario, predictAllStockouts(multiScenario), []).recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(multiRec.inventoryPosition.committedReceiptsBeforeStockoutUnits).toBe(15);
    expect(multiRec.inventoryPosition.committedReceiptsAfterStockoutUnits).toBe(14);
    expect(multiRec.inventoryPosition.inventoryPositionUnits).toBe(34);
    expect(multiRec.recommendedOrderUnits).toBe(0);

    // Approved transfer arriving AFTER projected stockout (delivery 5.0d > 4.0d cover) counts in horizon but triggers 2u bridge
    const stockouts = predictAllStockouts(BENCHMARK_SCENARIO);
    const { summaries } = analyzeAllExpiryRisks(BENCHMARK_SCENARIO);
    const redPlan = generateRedistributionPlan(BENCHMARK_SCENARIO, stockouts, summaries);
    const medXProposal = redPlan.proposals.find((p) => p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X')!;
    const lateApprovedTransfer = [{ ...medXProposal, status: 'approved' as const, effectiveDeliveryDays: 5 }];
    const lateTransferProc = buildProcurementPlan(BENCHMARK_SCENARIO, stockouts, lateApprovedTransfer).recommendations.find(
      (r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X',
    )!;
    expect(lateTransferProc.inventoryPosition.approvedTransfersBeforeStockoutUnits).toBe(0);
    expect(lateTransferProc.inventoryPosition.approvedTransfersAfterStockoutUnits).toBe(15);
    expect(lateTransferProc.bridgeShortage.required).toBe(true);
    expect(lateTransferProc.bridgeShortage.bridgeUnits).toBe(2);

    // Outbound deduction, expired exclusion, zero demand, and unknown demand
    const custom: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) => {
        if (rec.facilityId === 'FAC-C' && rec.medicineId === 'MED-X') {
          return { ...rec, consumptionHistory: [0, 0, 0, 0, 0, 0, 0] };
        }
        if (rec.facilityId === 'FAC-B' && rec.medicineId === 'MED-Z') {
          return { ...rec, consumptionHistory: [] };
        }
        return rec;
      }),
    };
    const customStockouts = predictAllStockouts(custom, DEFAULT_SUPPLY_POLICY);
    const customRed = generateRedistributionPlan(custom, customStockouts, analyzeAllExpiryRisks(custom).summaries);
    const customProc = buildProcurementPlan(custom, customStockouts, customRed.proposals, DEFAULT_SUPPLY_POLICY);

    const facAMedY = customProc.recommendations.find((r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-Y')!;
    expect(facAMedY.inventoryPosition.allocatedOutboundUnits).toBe(51);
    expect(facAMedY.inventoryPosition.inventoryPositionUnits).toBe(29);
    expect(facAMedY.recommendedOrderUnits).toBeGreaterThanOrEqual(0);
    expect(facAMedY.reasonCodes).toContain('OUTBOUND_ALLOCATION_SUBTRACTED');

    const zeroDemand = customProc.recommendations.find((r) => r.facilityId === 'FAC-C' && r.medicineId === 'MED-X')!;
    expect(zeroDemand.state).toBe('no_demand');
    expect(zeroDemand.recommendedOrderUnits).toBe(0);

    const unknownDemand = customProc.recommendations.find((r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-Z')!;
    expect(unknownDemand.state).toBe('unknown_demand');
    expect(unknownDemand.recommendedOrderUnits).toBe(0);
  });

  it('classifies actionable bridge responses separately from regular replenishment without fabricating emergency pricing', () => {
    // 1. Committed receipt arrives Day 5 after Day 4 stockout -> regular order = 0, but bridge action requires expediting R-DAY5
    const day5Scenario = makeFacAMedXScenario([
      { id: 'R-DAY5', medicineId: 'MED-X', quantityUnits: 30, expectedArrivalDate: '2026-01-20', status: 'committed' },
    ]);
    const day5Plan = buildProcurementPlan(day5Scenario, predictAllStockouts(day5Scenario), []);
    expect(day5Plan.actionRequired.some((r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X')).toBe(false);
    const expediteBridge = day5Plan.bridgeActions.find(
      (b) => b.facilityId === 'FAC-A' && b.medicineId === 'MED-X',
    )!;
    expect(expediteBridge).toBeDefined();
    expect(expediteBridge.category).toBe('expedite_existing_receipt');
    expect(expediteBridge.bridgeUnits).toBe(2);
    expect(expediteBridge.requiredByDate).toBe('2026-01-19');
    expect(expediteBridge.existingReceiptId).toBe('R-DAY5');
    expect(expediteBridge.existingReceiptArrivalDate).toBe('2026-01-20');
    expect(expediteBridge.leadTimeFeasibleWithoutExpedite).toBe(false);
    expect(expediteBridge.verificationStatus).toBe('requires_human_confirmation');
    expect(expediteBridge.estimatedEmergencyCost).toBeNull();

    // 2. When safe pending redistribution exists arriving before stockout -> emergency_redistribution (verified)
    const stockouts = predictAllStockouts(BENCHMARK_SCENARIO, DEFAULT_SUPPLY_POLICY);
    const redPlan = generateRedistributionPlan(
      BENCHMARK_SCENARIO,
      stockouts,
      analyzeAllExpiryRisks(BENCHMARK_SCENARIO).summaries,
      DEFAULT_SUPPLY_POLICY,
    );
    const benchPlan = buildProcurementPlan(BENCHMARK_SCENARIO, stockouts, redPlan.proposals, DEFAULT_SUPPLY_POLICY);
    const transferBridge = benchPlan.bridgeActions.find(
      (b) => b.facilityId === 'FAC-A' && b.medicineId === 'MED-X',
    )!;
    expect(transferBridge.category).toBe('emergency_redistribution');
    expect(transferBridge.matchingProposalId).toContain('FAC-B-FAC-A-MED-X');
    expect(transferBridge.verificationStatus).toBe('verified');
    expect(transferBridge.estimatedEmergencyCost).toBeNull();

    // 3. When no pending redistribution and no committed receipt -> emergency_bridge_procurement
    const noReceiptNoTransferPlan = buildProcurementPlan(BENCHMARK_SCENARIO, stockouts, [], DEFAULT_SUPPLY_POLICY);
    const emergencyProcBridge = noReceiptNoTransferPlan.bridgeActions.find(
      (b) => b.facilityId === 'FAC-A' && b.medicineId === 'MED-X',
    )!;
    expect(emergencyProcBridge.category).toBe('emergency_bridge_procurement');
    expect(emergencyProcBridge.bridgeUnits).toBe(3);
    expect(emergencyProcBridge.verificationStatus).toBe('requires_human_confirmation');
    expect(emergencyProcBridge.estimatedEmergencyCost).toBeNull();
  });
});
