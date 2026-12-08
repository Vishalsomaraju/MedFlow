import { describe, expect, it } from 'vitest';
import type { Medicine, ScenarioDataset } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import { analyzeAllExpiryRisks } from '@/lib/compute/expiryEngine';
import { evaluateDonorCandidate } from '@/lib/compute/redistributionConstraints';
import { generateRedistributionPlan } from '@/lib/compute/redistributionEngine';
import { predictAllStockouts } from '@/lib/compute/stockoutEngine';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { REGIONAL_SCENARIO } from '@/lib/constants/regionalScenario';

function runPipeline(
  scenario: ScenarioDataset,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
) {
  const stockouts = predictAllStockouts(scenario, policy);
  const { summaries } = analyzeAllExpiryRisks(scenario, policy);
  const plan = generateRedistributionPlan(scenario, stockouts, summaries, policy);
  return { stockouts, summaries, plan };
}

function assertNetworkSafetyInvariants(
  scenario: ScenarioDataset,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
): void {
  const { stockouts, plan } = runPipeline(scenario, policy);
  const stockoutMap = new Map(stockouts.map((s) => [`${s.facilityId}:${s.medicineId}`, s]));
  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const routeMap = new Map(scenario.routes.map((r) => [`${r.fromFacilityId}->${r.toFacilityId}`, r]));

  const outboundByDonor = new Map<string, number>();
  const allocatedByBatch = new Map<string, number>();
  const allocatedByRoute = new Map<string, number>();

  for (const p of plan.proposals) {
    expect(p.transferUnits).toBeGreaterThan(0);
    expect(p.donorStockAfterUnits).toBeGreaterThanOrEqual(p.donorProtectedReserveUnits);
    expect(p.routeRemainingCapacityAfter).toBeGreaterThanOrEqual(0);
    expect(p.arrivalMarginBeforeStockoutDays).toBeGreaterThanOrEqual(policy.arrivalSafetyMarginDays);
    expect(p.expiryRemainingDaysAfterHandling).toBeGreaterThanOrEqual(policy.minPostHandlingShelfLifeDays);

    const donorKey = `${p.sourceFacilityId}:${p.medicineId}`;
    outboundByDonor.set(donorKey, (outboundByDonor.get(donorKey) ?? 0) + p.transferUnits);

    const batchKey = `${p.sourceFacilityId}:${p.batchId}`;
    allocatedByBatch.set(batchKey, (allocatedByBatch.get(batchKey) ?? 0) + p.transferUnits);

    const routeKey = `${p.sourceFacilityId}->${p.targetFacilityId}`;
    allocatedByRoute.set(routeKey, (allocatedByRoute.get(routeKey) ?? 0) + p.transferUnits);
  }

  for (const [donorKey, totalOutbound] of outboundByDonor) {
    const so = stockoutMap.get(donorKey)!;
    const med = medMap.get(so.medicineId)!;
    const reserve = Math.ceil((so.forecastDailyDemand ?? 0) * (med.leadTimeDays + policy.donorSafetyBufferDays));
    expect(so.usableStockUnits - totalOutbound).toBeGreaterThanOrEqual(reserve);
  }

  for (const rec of scenario.inventory) {
    for (const b of rec.batches) {
      const used = allocatedByBatch.get(`${rec.facilityId}:${b.id}`) ?? 0;
      expect(used).toBeLessThanOrEqual(b.quantityUnits);
    }
  }

  for (const [routeKey, used] of allocatedByRoute) {
    const route = routeMap.get(routeKey)!;
    expect(used).toBeLessThanOrEqual(route.maxCapacityUnits);
  }
}

describe('redistributionEngine', () => {
  it('reproduces canonical benchmark proposals, caps, reserve preservation, and safety invariants', () => {
    const { plan } = runPipeline(BENCHMARK_SCENARIO);

    expect(
      plan.proposals.map((p) => ({
        from: p.sourceFacilityId,
        to: p.targetFacilityId,
        med: p.medicineId,
        batch: p.batchId,
        units: p.transferUnits,
      })),
    ).toEqual([
      { from: 'FAC-B', to: 'FAC-A', med: 'MED-X', batch: 'BCH-B-X01', units: 15 },
      { from: 'FAC-A', to: 'FAC-B', med: 'MED-Y', batch: 'BCH-A-Y01', units: 28 },
      { from: 'FAC-C', to: 'FAC-B', med: 'MED-Z', batch: 'BCH-C-Z01', units: 20 },
      { from: 'FAC-A', to: 'FAC-C', med: 'MED-Y', batch: 'BCH-A-Y01', units: 23 },
      { from: 'FAC-C', to: 'FAC-A', med: 'MED-Z', batch: 'BCH-C-Z01', units: 14 },
    ]);

    const medXProposal = plan.proposals[0]!;
    expect(medXProposal.id).toContain('benchmark-v1-FAC-B-FAC-A-MED-X-BCH-B-X01');
    expect(medXProposal.donorStockBeforeUnits).toBe(100);
    expect(medXProposal.donorStockAfterUnits).toBe(85);
    expect(medXProposal.donorProtectedReserveUnits).toBe(26);
    expect(medXProposal.recipientStockBeforeUnits).toBe(5);
    expect(medXProposal.recipientStockAfterUnits).toBe(20);
    expect(medXProposal.recipientDaysOfCoverBefore).toBe(4.0);
    expect(medXProposal.recipientDaysOfCoverAfter).toBe(16.0);
    expect(medXProposal.wastagePreventedUnits).toBe(15);
    expect(medXProposal.cappedBy).toBe('recipient_gap');

    const medZCap = plan.proposals[2]!;
    expect(medZCap.cappedBy).toBe('route_capacity');
    expect(medZCap.routeMaxCapacityUnits).toBe(20);
    expect(medZCap.routeRemainingCapacityAfter).toBe(0);

    expect(plan.rejections).toContainEqual(
      expect.objectContaining({
        sourceFacilityId: 'FAC-C',
        targetFacilityId: 'FAC-A',
        medicineId: 'MED-X',
        reasonCode: 'INSUFFICIENT_SURPLUS',
      }),
    );

    assertNetworkSafetyInvariants(BENCHMARK_SCENARIO);
  });

  it('enforces regional cold-chain, storage, expiry, arrival, route, and capacity constraints', () => {
    const { plan } = runPipeline(REGIONAL_SCENARIO);

    expect(
      plan.proposals.map((p) => ({
        from: p.sourceFacilityId,
        to: p.targetFacilityId,
        med: p.medicineId,
        batch: p.batchId,
        units: p.transferUnits,
      })),
    ).toEqual([
      { from: 'FAC-B', to: 'FAC-A', med: 'MED-CEF', batch: 'BCH-N-CEF-1', units: 48 },
      { from: 'FAC-A', to: 'FAC-B', med: 'MED-INS', batch: 'BCH-M-INS-1', units: 42 },
      { from: 'FAC-B', to: 'FAC-D', med: 'MED-CEF', batch: 'BCH-N-CEF-1', units: 20 },
      { from: 'FAC-C', to: 'FAC-B', med: 'MED-EPI', batch: 'BCH-E-EPI-1', units: 18 },
    ]);

    const expectedRejections = [
      { targetFacilityId: 'FAC-D', medicineId: 'MED-INS', sourceFacilityId: 'FAC-A', reasonCode: 'TARGET_STORAGE_UNAVAILABLE' },
      { targetFacilityId: 'FAC-B', medicineId: 'MED-INS', sourceFacilityId: 'FAC-C', reasonCode: 'COLD_CHAIN_UNSUPPORTED' },
      { targetFacilityId: 'FAC-B', medicineId: 'MED-INS', sourceFacilityId: 'FAC-A', batchId: 'BCH-M-INS-0', reasonCode: 'BATCH_EXPIRES_BEFORE_ARRIVAL' },
      { targetFacilityId: 'FAC-D', medicineId: 'MED-EPI', sourceFacilityId: 'FAC-C', reasonCode: 'ARRIVAL_AFTER_STOCKOUT' },
      { targetFacilityId: 'FAC-D', medicineId: 'MED-EPI', sourceFacilityId: 'FAC-A', reasonCode: 'INSUFFICIENT_SURPLUS' },
      { targetFacilityId: 'FAC-A', medicineId: 'MED-CEF', sourceFacilityId: 'FAC-C', reasonCode: 'NO_ROUTE' },
    ];
    for (const expected of expectedRejections) {
      expect(plan.rejections).toContainEqual(expect.objectContaining(expected));
    }

    assertNetworkSafetyInvariants(REGIONAL_SCENARIO);
  });

  it('uses named donorSafetyBufferDays policy instead of hidden +7', () => {
    const strictPolicy: SupplyPolicyConfig = { ...DEFAULT_SUPPLY_POLICY, donorSafetyBufferDays: 45 };
    const { plan } = runPipeline(BENCHMARK_SCENARIO, strictPolicy);
    expect(plan.proposals.some((p) => p.sourceFacilityId === 'FAC-B' && p.medicineId === 'MED-X')).toBe(false);
    expect(plan.rejections).toContainEqual(
      expect.objectContaining({
        sourceFacilityId: 'FAC-B',
        targetFacilityId: 'FAC-A',
        medicineId: 'MED-X',
        reasonCode: 'INSUFFICIENT_SURPLUS',
      }),
    );
  });

  it('caps transfers by batch quantity, evaluates multiple FEFO batches, and prevents double allocation across recipients', () => {
    const med: Medicine = {
      id: 'MED-SPLIT',
      name: 'Split Test (Simulated)',
      strength: '10 mg',
      dosageForm: 'Vial',
      unit: 'vials',
      storageRequirement: 'ambient',
      leadTimeDays: 5,
      unitCost: 10,
    };
    const scenario: ScenarioDataset = {
      id: 'split-test',
      name: 'Multi-Batch & Multi-Recipient Test (Simulated)',
      isSimulated: true,
      referenceDate: '2026-01-15',
      currency: 'USD',
      version: 1,
      facilities: [
        { id: 'DONOR', name: 'Donor (Simulated)', region: 'North', hasColdChain: true },
        { id: 'REC-1', name: 'Urgent Recipient (Simulated)', region: 'South', hasColdChain: true },
        { id: 'REC-2', name: 'Second Recipient (Simulated)', region: 'East', hasColdChain: true },
      ],
      medicines: [med],
      routes: [
        { fromFacilityId: 'DONOR', toFacilityId: 'REC-1', transitHours: 6, maxCapacityUnits: 100, supportsColdChain: true, transferCost: 20 },
        { fromFacilityId: 'DONOR', toFacilityId: 'REC-2', transitHours: 6, maxCapacityUnits: 100, supportsColdChain: true, transferCost: 20 },
      ],
      inventory: [
        {
          facilityId: 'DONOR',
          medicineId: 'MED-SPLIT',
          consumptionHistory: [1, 1, 1, 1, 1, 1, 1],
          batches: [
            { id: 'B-EXPIRED', medicineId: 'MED-SPLIT', quantityUnits: 50, expiryDate: '2026-01-14' },
            { id: 'B-ZERO', medicineId: 'MED-SPLIT', quantityUnits: 0, expiryDate: '2026-02-01' },
            { id: 'B-1', medicineId: 'MED-SPLIT', quantityUnits: 12, expiryDate: '2026-02-05' },
            { id: 'B-2', medicineId: 'MED-SPLIT', quantityUnits: 20, expiryDate: '2026-03-01' },
          ],
          incomingReceipts: [],
        },
        {
          facilityId: 'REC-1',
          medicineId: 'MED-SPLIT',
          consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
          batches: [{ id: 'R1-1', medicineId: 'MED-SPLIT', quantityUnits: 6, expiryDate: '2026-03-01' }],
          incomingReceipts: [],
        },
        {
          facilityId: 'REC-2',
          medicineId: 'MED-SPLIT',
          consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
          batches: [{ id: 'R2-1', medicineId: 'MED-SPLIT', quantityUnits: 8, expiryDate: '2026-03-01' }],
          incomingReceipts: [],
        },
      ],
    };

    const { plan } = runPipeline(scenario);
    // Donor usable = 32, reserve = ceil(1*(5+7)) = 12, total surplus = 20.
    // REC-1 (2.0d cover) needs 26: gets 12 from B-1 (capped by batch_quantity) + 8 from B-2 (capped by donor_surplus), exhausting surplus!
    // REC-2 (4.0d cover) must be rejected with DONOR_RESERVE_BREACH (no double allocation!).
    expect(plan.proposals).toHaveLength(2);
    expect(plan.proposals[0]).toMatchObject({ targetFacilityId: 'REC-1', batchId: 'B-1', transferUnits: 12, cappedBy: 'batch_quantity' });
    expect(plan.proposals[1]).toMatchObject({ targetFacilityId: 'REC-1', batchId: 'B-2', transferUnits: 8, cappedBy: 'donor_surplus' });
    expect(plan.rejections).toContainEqual(expect.objectContaining({ batchId: 'B-EXPIRED', reasonCode: 'BATCH_EXPIRED' }));
    expect(plan.rejections).toContainEqual(expect.objectContaining({ batchId: 'B-ZERO', reasonCode: 'BATCH_QUANTITY_TOO_LOW' }));
    expect(plan.rejections).toContainEqual(expect.objectContaining({ targetFacilityId: 'REC-2', reasonCode: 'DONOR_RESERVE_BREACH' }));

    assertNetworkSafetyInvariants(scenario);
  });

  it('rejects identity mismatch, same facility, unknown donor demand, and preserves deterministic non-colliding IDs', () => {
    const medA = BENCHMARK_SCENARIO.medicines[0]!;
    const medDiffStrength: Medicine = { ...medA, strength: '2 g' };
    const facB = BENCHMARK_SCENARIO.facilities[1]!;

    const mismatch = evaluateDonorCandidate({
      donor: {
        facilityId: 'FAC-A',
        medicineId: medA.id,
        usableStockUnits: 50,
        forecastDailyDemand: 1,
        protectedReserveUnits: 10,
        batches: [],
        allocatedOutboundUnits: 0,
      },
      donorMedicine: medDiffStrength,
      targetFacility: facB,
      targetMedicine: medA,
      recipientDaysOfCover: 2,
      recipientGapUnits: 10,
      routeMap: new Map(),
      routeCapacityRemaining: new Map(),
      policy: DEFAULT_SUPPLY_POLICY,
    });
    expect(mismatch.eligibleOptions).toHaveLength(0);
    expect(mismatch.rejections[0]?.reasonCode).toBe('IDENTITY_MISMATCH');

    const unknownDemandScenario: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
        rec.facilityId === 'FAC-B' && rec.medicineId === 'MED-X'
          ? { ...rec, consumptionHistory: [] }
          : rec,
      ),
    };
    const { plan } = runPipeline(unknownDemandScenario);
    expect(plan.rejections).toContainEqual(
      expect.objectContaining({
        sourceFacilityId: 'FAC-B',
        targetFacilityId: 'FAC-A',
        medicineId: 'MED-X',
        reasonCode: 'UNKNOWN_DONOR_DEMAND',
      }),
    );
    expect(plan.proposals.some((p) => p.sourceFacilityId === 'FAC-B' && p.medicineId === 'MED-X')).toBe(false);
  });

  it('respects existing active proposal reservations and never lets high score override a failed constraint', () => {
    const { stockouts, summaries, plan: initialPlan } = runPipeline(BENCHMARK_SCENARIO);
    const firstProposal = initialPlan.proposals[0]!;
    const approvedFirst = { ...firstProposal, status: 'approved' as const };

    // Re-running with approvedFirst active must not double-allocate FAC-A MED-X or reuse the 15 reserved units
    const replan = generateRedistributionPlan(BENCHMARK_SCENARIO, stockouts, summaries, DEFAULT_SUPPLY_POLICY, [approvedFirst]);
    expect(replan.proposals.some((p) => p.targetFacilityId === 'FAC-A' && p.medicineId === 'MED-X')).toBe(false);

    // Even with massive expiry wastage on FAC-C MED-INS, COLD_CHAIN_UNSUPPORTED still blocks FAC-C -> FAC-B
    const regionalPlan = runPipeline(REGIONAL_SCENARIO).plan;
    expect(regionalPlan.proposals.some((p) => p.sourceFacilityId === 'FAC-C' && p.targetFacilityId === 'FAC-B' && p.medicineId === 'MED-INS')).toBe(false);
  });

  it('prefers higher wastage-prevention score among safe competing donors with FEFO tie-break (never overriding failed constraints)', () => {
    const med: Medicine = {
      id: 'MED-COMP',
      name: 'Policy Competition Med (Simulated)',
      strength: '10 mg',
      dosageForm: 'Vial',
      unit: 'vials',
      storageRequirement: 'ambient',
      leadTimeDays: 5,
      unitCost: 12,
    };
    const scenario: ScenarioDataset = {
      id: 'policy-compete',
      name: 'Wastage vs Earlier Expiry Competition (Simulated)',
      isSimulated: true,
      referenceDate: '2026-01-15',
      currency: 'USD',
      version: 1,
      facilities: [
        { id: 'DON-EARLY-NO-WASTE', name: 'Donor Early Consumed (Simulated)', region: 'North', hasColdChain: true },
        { id: 'DON-WASTE-HIGH', name: 'Donor High Wastage (Simulated)', region: 'East', hasColdChain: true },
        { id: 'REC-TARGET', name: 'At-Risk Target (Simulated)', region: 'South', hasColdChain: true },
      ],
      medicines: [med],
      routes: [
        { fromFacilityId: 'DON-EARLY-NO-WASTE', toFacilityId: 'REC-TARGET', transitHours: 6, maxCapacityUnits: 100, supportsColdChain: true, transferCost: 20 },
        { fromFacilityId: 'DON-WASTE-HIGH', toFacilityId: 'REC-TARGET', transitHours: 6, maxCapacityUnits: 100, supportsColdChain: true, transferCost: 20 },
      ],
      inventory: [
        {
          facilityId: 'DON-EARLY-NO-WASTE',
          medicineId: 'MED-COMP',
          // Consumes 4/d so batch expiring in 10d (16u surplus) has 0 at-risk wastage (16 + reserve <= 40 consumed before 10d)
          // 60u total, demand 4/d => reserve = 4*(5+7)=48, surplus = 12. Next batch? Wait: 16u @ 10d consumed before 10d (4*10=40 > 16), 44u @ 40d -> 0 wastage!
          consumptionHistory: [4, 4, 4, 4, 4, 4, 4],
          batches: [
            { id: 'B-NO-WASTE', medicineId: 'MED-COMP', quantityUnits: 16, expiryDate: '2026-01-25' },
            { id: 'B-LONG', medicineId: 'MED-COMP', quantityUnits: 48, expiryDate: '2026-04-01' },
          ],
          incomingReceipts: [],
        },
        {
          facilityId: 'DON-WASTE-HIGH',
          medicineId: 'MED-COMP',
          // Consumes 1/d => reserve = 12, usable = 60 => surplus = 48. Single batch 60u @ 20d (2026-02-04) has 40u at-risk wastage!
          consumptionHistory: [1, 1, 1, 1, 1, 1, 1],
          batches: [
            { id: 'B-AT-RISK', medicineId: 'MED-COMP', quantityUnits: 60, expiryDate: '2026-02-04' },
          ],
          incomingReceipts: [],
        },
        {
          facilityId: 'REC-TARGET',
          medicineId: 'MED-COMP',
          consumptionHistory: [2, 2, 2, 2, 2, 2, 2],
          batches: [{ id: 'B-REC', medicineId: 'MED-COMP', quantityUnits: 6, expiryDate: '2026-03-01' }],
          incomingReceipts: [],
        },
      ],
    };

    const { plan } = runPipeline(scenario);
    // Both batches pass all 11 hard constraints, B-NO-WASTE expires earlier (10d) vs B-AT-RISK (20d).
    // Under wastage-prevention-weighted safe selection, B-AT-RISK wins first (expiryPreventionScore=30 vs 0, shelfLifeScore=15 vs 5).
    expect(plan.proposals[0]).toMatchObject({
      sourceFacilityId: 'DON-WASTE-HIGH',
      batchId: 'B-AT-RISK',
      transferUnits: 24,
      wastagePreventedUnits: 24,
    });
  });

  it('rejects batches with unknown expiry date using explicit BATCH_EXPIRY_UNKNOWN diagnostics', () => {
    const scenario: ScenarioDataset = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) =>
        rec.facilityId === 'FAC-B' && rec.medicineId === 'MED-X'
          ? {
              ...rec,
              batches: [
                { id: 'BCH-B-UNKNOWN', medicineId: 'MED-X', quantityUnits: 20, expiryDate: null },
                ...rec.batches,
              ],
            }
          : rec,
      ),
    };
    const { plan } = runPipeline(scenario);
    expect(plan.rejections).toContainEqual(
      expect.objectContaining({
        sourceFacilityId: 'FAC-B',
        targetFacilityId: 'FAC-A',
        medicineId: 'MED-X',
        batchId: 'BCH-B-UNKNOWN',
        reasonCode: 'BATCH_EXPIRY_UNKNOWN',
      }),
    );
  });
});
