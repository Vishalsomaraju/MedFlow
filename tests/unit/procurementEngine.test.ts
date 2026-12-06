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

describe('procurementEngine', () => {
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
    expect(facAMedXBefore.inventoryPosition.inventoryPositionUnits).toBe(5);
    expect(facAMedXBefore.inventoryPosition.pendingProposalsExcludedUnits).toBe(15);
    expect(facAMedXBefore.reorderPointUnits).toBe(14);
    expect(facAMedXBefore.targetStockUnits).toBe(34);
    expect(facAMedXBefore.recommendedOrderUnits).toBe(29);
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
    expect(facAMedXAfter.inventoryPosition.inventoryPositionUnits).toBe(20);
    expect(facAMedXAfter.recommendedOrderUnits).toBe(0);
    expect(facAMedXAfter.needsReorder).toBe(false);

    const facBMedZAfter = afterApproval.recommendations.find(
      (r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-Z',
    )!;
    expect(facBMedZAfter.inventoryPosition.inventoryPositionUnits).toBe(35);
    expect(facBMedZAfter.recommendedOrderUnits).toBe(49);
  });

  it('counts only timely committed receipts, subtracts outbound allocations, and handles zero/unknown demand', () => {
    const custom: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) => {
        if (rec.facilityId === 'FAC-A' && rec.medicineId === 'MED-X') {
          return {
            ...rec,
            batches: [
              ...rec.batches,
              { id: 'BCH-EXP', medicineId: 'MED-X', quantityUnits: 50, expiryDate: '2026-01-10' },
            ],
            incomingReceipts: [
              { id: 'REC-EARLY', medicineId: 'MED-X', quantityUnits: 12, expectedArrivalDate: '2026-01-18', status: 'committed' },
              { id: 'REC-LATE', medicineId: 'MED-X', quantityUnits: 50, expectedArrivalDate: '2026-02-01', status: 'committed' },
              { id: 'REC-PLANNED', medicineId: 'MED-X', quantityUnits: 50, expectedArrivalDate: '2026-01-16', status: 'planned' },
            ],
          };
        }
        if (rec.facilityId === 'FAC-C' && rec.medicineId === 'MED-X') {
          return { ...rec, consumptionHistory: [0, 0, 0, 0, 0, 0, 0] };
        }
        if (rec.facilityId === 'FAC-B' && rec.medicineId === 'MED-Z') {
          return { ...rec, consumptionHistory: [] };
        }
        return rec;
      }),
    };

    const stockouts = predictAllStockouts(custom, DEFAULT_SUPPLY_POLICY);
    const { summaries } = analyzeAllExpiryRisks(custom, DEFAULT_SUPPLY_POLICY);
    const redPlan = generateRedistributionPlan(custom, stockouts, summaries, DEFAULT_SUPPLY_POLICY);
    const proc = buildProcurementPlan(custom, stockouts, redPlan.proposals, DEFAULT_SUPPLY_POLICY);

    const facAMedX = proc.recommendations.find((r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-X')!;
    expect(facAMedX.inventoryPosition.usableOnHandUnits).toBe(5);
    expect(facAMedX.inventoryPosition.expiredStockExcludedUnits).toBe(50);
    expect(facAMedX.inventoryPosition.committedReceiptsBeforeNeedUnits).toBe(12);
    expect(facAMedX.inventoryPosition.inventoryPositionUnits).toBe(17);
    expect(facAMedX.recommendedOrderUnits).toBe(0);

    const facBMedX = proc.recommendations.find((r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-X')!;
    expect(facBMedX.inventoryPosition.allocatedOutboundUnits).toBe(0);

    const facCMedY = proc.recommendations.find((r) => r.facilityId === 'FAC-A' && r.medicineId === 'MED-Y')!;
    expect(facCMedY.inventoryPosition.allocatedOutboundUnits).toBe(51);
    expect(facCMedY.inventoryPosition.inventoryPositionUnits).toBe(29);
    expect(facCMedY.reasonCodes).toContain('OUTBOUND_ALLOCATION_SUBTRACTED');

    const zeroDemand = proc.recommendations.find((r) => r.facilityId === 'FAC-C' && r.medicineId === 'MED-X')!;
    expect(zeroDemand.state).toBe('no_demand');
    expect(zeroDemand.recommendedOrderUnits).toBe(0);

    const unknownDemand = proc.recommendations.find((r) => r.facilityId === 'FAC-B' && r.medicineId === 'MED-Z')!;
    expect(unknownDemand.state).toBe('unknown_demand');
    expect(unknownDemand.recommendedOrderUnits).toBe(0);
  });
});
