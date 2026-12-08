import type { Batch, IncomingReceipt, ScenarioDataset } from '@shared/contracts/domain';
import type { NetworkEvaluation } from '@shared/contracts/lifecycle';
import { DEFAULT_SUPPLY_POLICY, type SupplyPolicyConfig } from '@shared/contracts/policy';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { addDaysToIsoDate, daysBetweenIsoDates, isValidIsoDate } from './assertions';
import { recomputeNetworkState } from './transferLifecycle';

export interface SimulatedShipmentInput {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly batchId: string;
  readonly quantityUnits: number;
  readonly expiryDate: string;
  readonly arrivalDate: string;
}

export interface SimulatedConsumptionInput {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly consumedUnits: number;
}

export interface SimulatedDemandInput {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly observedDailyDemand: number;
}

export type SimulationMutationResult =
  | { readonly ok: true; readonly evaluation: NetworkEvaluation; readonly summary: string }
  | { readonly ok: false; readonly message: string };

export function simulateShipmentReceipt(
  scenario: ScenarioDataset,
  input: SimulatedShipmentInput,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
  existingProposals: readonly TransferProposal[] = [],
): SimulationMutationResult {
  const batchId = input.batchId.trim();
  if (batchId.length === 0 || batchId.length > 60) {
    return { ok: false, message: 'Batch ID must be 1 to 60 characters.' };
  }
  if (!Number.isInteger(input.quantityUnits) || input.quantityUnits < 1 || input.quantityUnits > 1_000_000) {
    return { ok: false, message: 'Shipment quantity must be an integer between 1 and 1,000,000.' };
  }
  if (!isValidIsoDate(input.arrivalDate) || !isValidIsoDate(input.expiryDate)) {
    return { ok: false, message: 'Arrival date and expiry date must be valid YYYY-MM-DD dates.' };
  }
  if (daysBetweenIsoDates(scenario.referenceDate, input.arrivalDate) < 0) {
    return { ok: false, message: `Arrival date cannot precede current simulation date (${scenario.referenceDate}).` };
  }
  if (daysBetweenIsoDates(input.arrivalDate, input.expiryDate) <= 0) {
    return { ok: false, message: 'Batch expiry date must be strictly after arrival date.' };
  }

  const record = scenario.inventory.find(
    (inv) => inv.facilityId === input.facilityId && inv.medicineId === input.medicineId,
  );
  if (!record) {
    return { ok: false, message: 'Unknown facility and medicine combination.' };
  }

  const facilityRecords = scenario.inventory.filter((inv) => inv.facilityId === input.facilityId);
  const hasDuplicateBatch = facilityRecords.some(
    (inv) =>
      inv.batches.some((b) => b.id === batchId) ||
      inv.incomingReceipts.some((r) => r.batchId === batchId || r.id === `RCP-${batchId}`),
  );
  if (hasDuplicateBatch) {
    return { ok: false, message: `Batch ID '${batchId}' already exists at ${input.facilityId}.` };
  }

  const arrivesNow = input.arrivalDate === scenario.referenceDate;
  const nextScenario: ScenarioDataset = {
    ...scenario,
    version: scenario.version + 1,
    inventory: scenario.inventory.map((inv) => {
      if (inv.facilityId !== input.facilityId || inv.medicineId !== input.medicineId) return inv;
      if (arrivesNow) {
        const nextBatch: Batch = {
          id: batchId,
          medicineId: input.medicineId,
          quantityUnits: input.quantityUnits,
          expiryDate: input.expiryDate,
        };
        return { ...inv, batches: [...inv.batches, nextBatch] };
      }
      const nextReceipt: IncomingReceipt = {
        id: `RCP-${batchId}`,
        medicineId: input.medicineId,
        quantityUnits: input.quantityUnits,
        expectedArrivalDate: input.arrivalDate,
        status: 'committed',
        batchId,
        expiryDate: input.expiryDate,
      };
      return { ...inv, incomingReceipts: [...inv.incomingReceipts, nextReceipt] };
    }),
  };

  const evaluation = recomputeNetworkState(nextScenario, policy, existingProposals);
  return {
    ok: true,
    evaluation,
    summary: arrivesNow
      ? `Simulated immediate receipt: added batch ${batchId} (${input.quantityUnits} u, exp ${input.expiryDate}) to ${input.facilityId}.`
      : `Simulated future receipt scheduled: batch ${batchId} (${input.quantityUnits} u) arrives ${input.arrivalDate} at ${input.facilityId} (not usable until arrival).`,
  };
}

export function advanceSimulationDate(
  scenario: ScenarioDataset,
  days = 1,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
  existingProposals: readonly TransferProposal[] = [],
): SimulationMutationResult {
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    return { ok: false, message: 'Simulation advance must be an integer between 1 and 90 days.' };
  }
  const nextDate = addDaysToIsoDate(scenario.referenceDate, days);
  let promotedCount = 0;

  const nextScenario: ScenarioDataset = {
    ...scenario,
    referenceDate: nextDate,
    version: scenario.version + 1,
    inventory: scenario.inventory.map((inv) => {
      const remainingReceipts: IncomingReceipt[] = [];
      const arrivedBatches: Batch[] = [...inv.batches];

      for (const receipt of inv.incomingReceipts) {
        const hasArrived = daysBetweenIsoDates(nextDate, receipt.expectedArrivalDate) <= 0;
        if (receipt.status === 'committed' && hasArrived) {
          const batchId = receipt.batchId ?? `ARR-${receipt.id}`;
          const expiryDate = receipt.expiryDate ?? null;
          if (!arrivedBatches.some((b) => b.id === batchId)) {
            arrivedBatches.push({
              id: batchId,
              medicineId: inv.medicineId,
              quantityUnits: receipt.quantityUnits,
              expiryDate,
            });
            promotedCount += 1;
          }
        } else {
          remainingReceipts.push(receipt);
        }
      }
      return {
        ...inv,
        batches: arrivedBatches,
        incomingReceipts: remainingReceipts,
      };
    }),
  };

  const evaluation = recomputeNetworkState(nextScenario, policy, existingProposals);
  return {
    ok: true,
    evaluation,
    summary:
      promotedCount > 0
        ? `Advanced simulation date to ${nextDate}; ${promotedCount} committed shipment(s) arrived and became usable stock.`
        : `Advanced simulation date to ${nextDate}.`,
  };
}

export function simulateConsumptionEvent(
  scenario: ScenarioDataset,
  input: SimulatedConsumptionInput,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
  existingProposals: readonly TransferProposal[] = [],
): SimulationMutationResult {
  if (!Number.isInteger(input.consumedUnits) || input.consumedUnits < 1 || input.consumedUnits > 100_000) {
    return { ok: false, message: 'Consumed units must be a positive integer.' };
  }
  const record = scenario.inventory.find(
    (inv) => inv.facilityId === input.facilityId && inv.medicineId === input.medicineId,
  );
  if (!record) {
    return { ok: false, message: 'Unknown facility and medicine combination.' };
  }

  const usableSorted = record.batches
    .map((batch) => ({
      batch,
      daysUntilExpiry: batch.expiryDate === null ? null : daysBetweenIsoDates(scenario.referenceDate, batch.expiryDate),
    }))
    .filter((b): b is { readonly batch: Batch; readonly daysUntilExpiry: number } => b.daysUntilExpiry !== null && b.daysUntilExpiry > 0)
    .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry || a.batch.id.localeCompare(b.batch.id));

  const usableTotal = usableSorted.reduce((s, b) => s + b.batch.quantityUnits, 0);
  if (input.consumedUnits > usableTotal) {
    return {
      ok: false,
      message: `Cannot consume ${input.consumedUnits} units; ${input.facilityId} only holds ${usableTotal} usable units.`,
    };
  }

  let remainingToDeduct = input.consumedUnits;
  const deductions = new Map<string, number>();
  for (const item of usableSorted) {
    if (remainingToDeduct <= 0) break;
    const take = Math.min(remainingToDeduct, item.batch.quantityUnits);
    if (take > 0) {
      deductions.set(item.batch.id, take);
      remainingToDeduct -= take;
    }
  }

  const nextScenario: ScenarioDataset = {
    ...scenario,
    version: scenario.version + 1,
    inventory: scenario.inventory.map((inv) => {
      if (inv.facilityId !== input.facilityId || inv.medicineId !== input.medicineId) return inv;
      return {
        ...inv,
        batches: inv.batches.map((b) => {
          const taken = deductions.get(b.id) ?? 0;
          return taken > 0 ? { ...b, quantityUnits: b.quantityUnits - taken } : b;
        }),
        consumptionHistory: [...inv.consumptionHistory, input.consumedUnits],
      };
    }),
  };

  const evaluation = recomputeNetworkState(nextScenario, policy, existingProposals);
  return {
    ok: true,
    evaluation,
    summary: `Simulated FEFO consumption of ${input.consumedUnits} units of ${input.medicineId} at ${input.facilityId}.`,
  };
}

export function appendDemandObservation(
  scenario: ScenarioDataset,
  input: SimulatedDemandInput,
  policy: SupplyPolicyConfig = DEFAULT_SUPPLY_POLICY,
  existingProposals: readonly TransferProposal[] = [],
): SimulationMutationResult {
  if (!Number.isFinite(input.observedDailyDemand) || input.observedDailyDemand < 0 || input.observedDailyDemand > 100_000) {
    return { ok: false, message: 'Observed daily demand must be a finite number between 0 and 100,000.' };
  }
  const record = scenario.inventory.find(
    (inv) => inv.facilityId === input.facilityId && inv.medicineId === input.medicineId,
  );
  if (!record) {
    return { ok: false, message: 'Unknown facility and medicine combination.' };
  }
  if (record.consumptionHistory.length >= 365) {
    return { ok: false, message: 'Maximum 365-day consumption history reached for this record.' };
  }

  const nextScenario: ScenarioDataset = {
    ...scenario,
    version: scenario.version + 1,
    inventory: scenario.inventory.map((inv) =>
      inv.facilityId === input.facilityId && inv.medicineId === input.medicineId
        ? { ...inv, consumptionHistory: [...inv.consumptionHistory, input.observedDailyDemand] }
        : inv,
    ),
  };

  const evaluation = recomputeNetworkState(nextScenario, policy, existingProposals);
  return {
    ok: true,
    evaluation,
    summary: `Appended simulated demand observation (${input.observedDailyDemand}/day) for ${input.facilityId} · ${input.medicineId}.`,
  };
}
