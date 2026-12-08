import type {
  Batch,
  Facility,
  Medicine,
  StockoutResult,
  TransportRoute,
} from '@shared/contracts/domain';
import type { SupplyPolicyConfig } from '@shared/contracts/policy';
import type {
  CandidateRejection,
  FeasibilityScoreBreakdown,
} from '@shared/contracts/redistribution';
import { hasExactMedicineIdentity, roundTo } from './assertions';

export interface MutableBatchState {
  readonly batch: Batch;
  readonly daysUntilExpiry: number | null;
  remainingUnits: number;
  atRiskRemainingUnits: number;
}

export interface MutableDonorState {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly usableStockUnits: number;
  readonly forecastDailyDemand: number | null;
  readonly protectedReserveUnits: number | null;
  readonly batches: readonly MutableBatchState[];
  allocatedOutboundUnits: number;
}

export interface EligibleBatchCandidate {
  readonly donor: MutableDonorState;
  readonly batchState: MutableBatchState;
  readonly route: TransportRoute;
  readonly routeKey: string;
  readonly effectiveDeliveryDays: number;
  readonly arrivalMarginDays: number;
  readonly expiryRemainingDaysAfterHandling: number;
  readonly scoreBreakdown: FeasibilityScoreBreakdown;
}

export function computeProtectedReserveUnits(
  stockout: StockoutResult,
  leadTimeDays: number,
  policy: SupplyPolicyConfig,
): number | null {
  if (stockout.state === 'unknown_demand') return null;
  if (stockout.state === 'no_demand') return 0;
  return Math.ceil(stockout.forecastDailyDemand * (leadTimeDays + policy.donorSafetyBufferDays));
}

export function computeDonorAvailableSurplus(donor: MutableDonorState): number {
  if (donor.protectedReserveUnits === null) return 0;
  return Math.max(
    0,
    Math.floor(donor.usableStockUnits - donor.protectedReserveUnits - donor.allocatedOutboundUnits),
  );
}

/**
 * Computes a deterministic 0..100 ranking score ONLY after every hard safety constraint passes.
 */
export function scoreEligibleCandidate(
  recipientDaysOfCover: number,
  wastagePreventableUnits: number,
  expiryRemainingDays: number,
  transitHours: number,
): FeasibilityScoreBreakdown {
  const urgencyScore = Math.max(0, Math.round(40 - recipientDaysOfCover * 3));
  const expiryPreventionScore = Math.min(30, Math.round(wastagePreventableUnits * 1.2));
  const shelfLifeScore = expiryRemainingDays >= 10 ? 15 : 5;
  const transitPenalty = Math.min(15, Math.round((transitHours / 24) * 10));
  const totalScore = Math.min(
    100,
    Math.max(10, 25 + urgencyScore + expiryPreventionScore + shelfLifeScore - transitPenalty),
  );
  return { totalScore, urgencyScore, expiryPreventionScore, shelfLifeScore, transitPenalty };
}

function makeRejection(
  sourceFacilityId: string,
  targetFacilityId: string,
  medicineId: string,
  reasonCode: CandidateRejection['reasonCode'],
  detailValues: Record<string, number | string | boolean>,
  batchId?: string,
): CandidateRejection {
  return {
    sourceFacilityId,
    targetFacilityId,
    medicineId,
    ...(batchId !== undefined ? { batchId } : {}),
    reasonCode,
    detailValues,
  };
}

export interface DonorEvalInput {
  readonly donor: MutableDonorState;
  readonly donorMedicine: Medicine;
  readonly targetFacility: Facility;
  readonly targetMedicine: Medicine;
  readonly recipientDaysOfCover: number;
  readonly recipientGapUnits: number;
  readonly routeMap: ReadonlyMap<string, TransportRoute>;
  readonly routeCapacityRemaining: ReadonlyMap<string, number>;
  readonly policy: SupplyPolicyConfig;
}

interface RouteGatePass {
  readonly route: TransportRoute;
  readonly routeKey: string;
  readonly availableSurplus: number;
  readonly remainingCap: number;
  readonly rawDeliveryDays: number;
}

function checkDonorAndRouteGate(
  input: DonorEvalInput,
  rejections: CandidateRejection[],
): RouteGatePass | null {
  const { donor, donorMedicine, targetFacility, targetMedicine, recipientDaysOfCover, routeMap, routeCapacityRemaining, policy } = input;
  const srcId = donor.facilityId;
  const dstId = targetFacility.id;
  const medId = targetMedicine.id;

  if (srcId === dstId) {
    rejections.push(makeRejection(srcId, dstId, medId, 'SAME_FACILITY', {}));
    return null;
  }
  if (!hasExactMedicineIdentity(donorMedicine, targetMedicine)) {
    rejections.push(makeRejection(srcId, dstId, medId, 'IDENTITY_MISMATCH', { donorMedId: donorMedicine.id }));
    return null;
  }
  if (targetMedicine.storageRequirement === 'refrigerated' && !targetFacility.hasColdChain) {
    rejections.push(makeRejection(srcId, dstId, medId, 'TARGET_STORAGE_UNAVAILABLE', { requiresColdChain: true }));
    return null;
  }
  if (donor.protectedReserveUnits === null) {
    rejections.push(makeRejection(srcId, dstId, medId, 'UNKNOWN_DONOR_DEMAND', {}));
    return null;
  }
  const availableSurplus = computeDonorAvailableSurplus(donor);
  if (availableSurplus < policy.minTransferUnits) {
    const unallocatedSurplus = donor.usableStockUnits - donor.protectedReserveUnits;
    const reason = unallocatedSurplus >= policy.minTransferUnits && donor.allocatedOutboundUnits > 0
      ? 'DONOR_RESERVE_BREACH'
      : 'INSUFFICIENT_SURPLUS';
    rejections.push(makeRejection(srcId, dstId, medId, reason, {
      usableStockUnits: donor.usableStockUnits,
      protectedReserveUnits: donor.protectedReserveUnits,
      allocatedOutboundUnits: donor.allocatedOutboundUnits,
      availableSurplusUnits: availableSurplus,
    }));
    return null;
  }

  const routeKey = `${srcId}->${dstId}`;
  const route = routeMap.get(routeKey);
  if (!route) {
    rejections.push(makeRejection(srcId, dstId, medId, 'NO_ROUTE', { routeKey }));
    return null;
  }
  if (targetMedicine.storageRequirement === 'refrigerated' && !route.supportsColdChain) {
    rejections.push(makeRejection(srcId, dstId, medId, 'COLD_CHAIN_UNSUPPORTED', { routeKey }));
    return null;
  }
  const remainingCap = routeCapacityRemaining.get(routeKey) ?? 0;
  if (remainingCap < policy.minTransferUnits) {
    rejections.push(makeRejection(srcId, dstId, medId, 'ROUTE_CAPACITY_EXCEEDED', {
      routeMaxCapacityUnits: route.maxCapacityUnits,
      routeRemainingCapacityUnits: remainingCap,
    }));
    return null;
  }
  const rawDeliveryDays = (route.transitHours + policy.handlingBufferHours) / 24;
  if (rawDeliveryDays + policy.arrivalSafetyMarginDays > recipientDaysOfCover + 1e-9) {
    rejections.push(makeRejection(srcId, dstId, medId, 'ARRIVAL_AFTER_STOCKOUT', {
      effectiveDeliveryDays: roundTo(rawDeliveryDays, 3),
      arrivalSafetyMarginDays: policy.arrivalSafetyMarginDays,
      recipientDaysOfCover,
    }));
    return null;
  }
  return { route, routeKey, availableSurplus, remainingCap, rawDeliveryDays };
}

export function evaluateDonorCandidate(input: DonorEvalInput): {
  readonly eligibleOptions: readonly EligibleBatchCandidate[];
  readonly rejections: readonly CandidateRejection[];
} {
  const rejections: CandidateRejection[] = [];
  const gate = checkDonorAndRouteGate(input, rejections);
  if (!gate) return { eligibleOptions: [], rejections };

  const { donor, targetFacility, targetMedicine, recipientDaysOfCover, recipientGapUnits, policy } = input;
  const srcId = donor.facilityId;
  const dstId = targetFacility.id;
  const medId = targetMedicine.id;
  const eligibleOptions: EligibleBatchCandidate[] = [];

  for (const batchState of donor.batches) {
    const { daysUntilExpiry } = batchState;
    if (daysUntilExpiry === null) {
      rejections.push(makeRejection(srcId, dstId, medId, 'BATCH_EXPIRY_UNKNOWN', { expiryUnknown: true }, batchState.batch.id));
      continue;
    }
    if (daysUntilExpiry <= 0) {
      rejections.push(makeRejection(srcId, dstId, medId, 'BATCH_EXPIRED', { daysUntilExpiry }, batchState.batch.id));
      continue;
    }
    if (batchState.remainingUnits < policy.minTransferUnits) {
      const reason = batchState.batch.quantityUnits >= policy.minTransferUnits ? 'BATCH_ALREADY_RESERVED' : 'BATCH_QUANTITY_TOO_LOW';
      rejections.push(makeRejection(srcId, dstId, medId, reason, { remainingUnits: batchState.remainingUnits }, batchState.batch.id));
      continue;
    }
    const rawExpiryRemaining = daysUntilExpiry - gate.rawDeliveryDays;
    if (rawExpiryRemaining < policy.minPostHandlingShelfLifeDays - 1e-9) {
      rejections.push(makeRejection(srcId, dstId, medId, 'BATCH_EXPIRES_BEFORE_ARRIVAL', {
        daysUntilExpiry,
        effectiveDeliveryDays: roundTo(gate.rawDeliveryDays, 3),
        expiryRemainingDaysAfterHandling: roundTo(rawExpiryRemaining, 3),
        minPostHandlingShelfLifeDays: policy.minPostHandlingShelfLifeDays,
      }, batchState.batch.id));
      continue;
    }

    const estQty = Math.min(recipientGapUnits, gate.availableSurplus, batchState.remainingUnits, gate.remainingCap);
    const estWastageSaved = Math.min(estQty, batchState.atRiskRemainingUnits);
    const expiryRemainingDaysAfterHandling = roundTo(rawExpiryRemaining, 3);
    eligibleOptions.push({
      donor,
      batchState,
      route: gate.route,
      routeKey: gate.routeKey,
      effectiveDeliveryDays: roundTo(gate.rawDeliveryDays, 3),
      arrivalMarginDays: roundTo(recipientDaysOfCover - gate.rawDeliveryDays, 3),
      expiryRemainingDaysAfterHandling,
      scoreBreakdown: scoreEligibleCandidate(recipientDaysOfCover, estWastageSaved, expiryRemainingDaysAfterHandling, gate.route.transitHours),
    });
  }

  if (eligibleOptions.length === 0 && donor.batches.length === 0) {
    rejections.push(makeRejection(srcId, dstId, medId, 'NO_ELIGIBLE_BATCHES', {}));
  }
  return { eligibleOptions, rejections };
}
