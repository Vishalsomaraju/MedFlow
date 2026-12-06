import { describe, expect, it } from 'vitest';
import type { Medicine } from '@shared/contracts/domain';
import { DEFAULT_SUPPLY_POLICY } from '@shared/contracts/policy';
import { hasExactMedicineIdentity } from '@/lib/compute/assertions';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { REGIONAL_SCENARIO } from '@/lib/constants/regionalScenario';
import { validatePolicyConfig } from '@/lib/validation/policyValidator';
import { validateScenarioDataset } from '@/lib/validation/scenarioValidator';

describe('scenario and policy validation', () => {
  it('accepts bundled simulated benchmark and regional scenarios plus default policy', () => {
    const benchmarkRes = validateScenarioDataset(BENCHMARK_SCENARIO);
    const regionalRes = validateScenarioDataset(REGIONAL_SCENARIO);
    const policyRes = validatePolicyConfig(DEFAULT_SUPPLY_POLICY);

    expect(benchmarkRes.ok).toBe(true);
    expect(regionalRes.ok).toBe(true);
    expect(policyRes.ok).toBe(true);
  });

  it('rejects editable currentStock field and preserves batches as sole stock truth', () => {
    const firstInv = BENCHMARK_SCENARIO.inventory[0];
    expect(firstInv).toBeDefined();
    const mutated = {
      ...BENCHMARK_SCENARIO,
      inventory: [{ ...firstInv, currentStock: 5 }, ...BENCHMARK_SCENARIO.inventory.slice(1)],
    };

    const res = validateScenarioDataset(mutated);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.issues.some((i) => i.path.includes('currentStock'))).toBe(true);
    }
  });

  it('rejects duplicate facility IDs, duplicate batch IDs, invalid ISO dates, and self-routes', () => {
    const facA = BENCHMARK_SCENARIO.facilities[0]!;
    const invA = BENCHMARK_SCENARIO.inventory[0]!;
    const batchA = invA.batches[0]!;
    const badScenario = {
      ...BENCHMARK_SCENARIO,
      referenceDate: '2026-02-30',
      facilities: [...BENCHMARK_SCENARIO.facilities, facA],
      routes: [
        ...BENCHMARK_SCENARIO.routes,
        { fromFacilityId: 'FAC-A', toFacilityId: 'FAC-A', transitHours: 2, maxCapacityUnits: 10, supportsColdChain: true, transferCost: 10 },
      ],
      inventory: [
        { ...invA, batches: [batchA, { ...batchA, quantityUnits: 2.5 }] },
        ...BENCHMARK_SCENARIO.inventory.slice(1),
      ],
    };

    const res = validateScenarioDataset(badScenario);
    expect(res.ok).toBe(false);
    if (!res.ok) {
      const paths = res.issues.map((i) => i.path);
      expect(paths).toContain('scenario.referenceDate');
      expect(paths.some((p) => p.includes('facilities'))).toBe(true);
      expect(paths.some((p) => p.includes('routes'))).toBe(true);
      expect(paths.some((p) => p.includes('quantityUnits'))).toBe(true);
      expect(paths.some((p) => p.includes('batches[1].id'))).toBe(true);
    }
  });

  it('rejects non-simulated flag, unsupported currency, and invalid policy bounds', () => {
    const resScenario = validateScenarioDataset({ ...BENCHMARK_SCENARIO, isSimulated: false, currency: 'EUR' });
    expect(resScenario.ok).toBe(false);

    const resPolicy = validatePolicyConfig({ ...DEFAULT_SUPPLY_POLICY, emaAlpha: 0, stockoutWarningBufferDays: 20, stockoutWatchBufferDays: 5 });
    expect(resPolicy.ok).toBe(false);
  });

  it('enforces exact medicine identity matching across strength, dosageForm, unit, and storage', () => {
    const base: Medicine = BENCHMARK_SCENARIO.medicines[0]!;
    expect(hasExactMedicineIdentity(base, { ...base })).toBe(true);
    expect(hasExactMedicineIdentity(base, { ...base, strength: '500 mg' })).toBe(false);
    expect(hasExactMedicineIdentity(base, { ...base, dosageForm: 'Tablet' })).toBe(false);
    expect(hasExactMedicineIdentity(base, { ...base, storageRequirement: 'ambient' })).toBe(false);
  });
});
