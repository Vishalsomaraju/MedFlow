import type { SupportedCurrency, TransferStatus } from './domain';

export type RejectionReasonCode =
  | 'IDENTITY_MISMATCH'
  | 'SAME_FACILITY'
  | 'TARGET_STORAGE_UNAVAILABLE'
  | 'UNKNOWN_DONOR_DEMAND'
  | 'INSUFFICIENT_SURPLUS'
  | 'DONOR_RESERVE_BREACH'
  | 'NO_ROUTE'
  | 'COLD_CHAIN_UNSUPPORTED'
  | 'ROUTE_CAPACITY_EXCEEDED'
  | 'ARRIVAL_AFTER_STOCKOUT'
  | 'NO_ELIGIBLE_BATCHES'
  | 'BATCH_EXPIRED'
  | 'BATCH_EXPIRY_UNKNOWN'
  | 'BATCH_QUANTITY_TOO_LOW'
  | 'BATCH_EXPIRES_BEFORE_ARRIVAL'
  | 'BATCH_ALREADY_RESERVED'
  | 'BELOW_MIN_TRANSFER_UNITS';

export type TransferCapReason =
  | 'recipient_gap'
  | 'donor_surplus'
  | 'batch_quantity'
  | 'route_capacity';

export interface CandidateRejection {
  readonly sourceFacilityId: string;
  readonly targetFacilityId: string;
  readonly medicineId: string;
  readonly batchId?: string;
  readonly reasonCode: RejectionReasonCode;
  readonly detailValues: Readonly<Record<string, number | string | boolean>>;
}

export interface FeasibilityScoreBreakdown {
  readonly totalScore: number;
  readonly urgencyScore: number;
  readonly expiryPreventionScore: number;
  readonly shelfLifeScore: number;
  readonly transitPenalty: number;
}

export interface TransferProposal {
  readonly id: string;
  readonly scenarioId: string;
  readonly scenarioVersion: number;
  readonly sourceFacilityId: string;
  readonly targetFacilityId: string;
  readonly medicineId: string;
  readonly batchId: string;
  readonly batchExpiryDate: string;
  readonly batchDaysUntilExpiry: number;
  readonly transferUnits: number;
  readonly unit: string;
  readonly status: TransferStatus;
  readonly donorStockBeforeUnits: number;
  readonly donorStockAfterUnits: number;
  readonly donorProtectedReserveUnits: number;
  readonly donorDaysOfCoverBefore: number | null;
  readonly donorDaysOfCoverAfter: number | null;
  readonly recipientStockBeforeUnits: number;
  readonly recipientStockAfterUnits: number;
  readonly recipientDaysOfCoverBefore: number;
  readonly recipientDaysOfCoverAfter: number;
  readonly transitHours: number;
  readonly handlingBufferHours: number;
  readonly effectiveDeliveryDays: number;
  readonly expectedReadyDate: string;
  readonly arrivalMarginBeforeStockoutDays: number;
  readonly expiryRemainingDaysAfterHandling: number;
  readonly routeMaxCapacityUnits: number;
  readonly routeRemainingCapacityBefore: number;
  readonly routeRemainingCapacityAfter: number;
  readonly coldChainRequired: boolean;
  readonly coldChainCompatible: boolean;
  readonly transferCost: number;
  readonly currency: SupportedCurrency;
  readonly wastagePreventedUnits: number;
  readonly cappedBy: TransferCapReason;
  readonly feasibilityScore: number;
  readonly scoreBreakdown: FeasibilityScoreBreakdown;
  readonly eligibilityReasonCodes: readonly string[];
  readonly invalidationReason?: string;
}

export interface RecipientRedistributionDiagnostic {
  readonly targetFacilityId: string;
  readonly medicineId: string;
  readonly recipientGapUnits: number;
  readonly allocatedUnits: number;
  readonly unmetGapUnits: number;
  readonly proposalIds: readonly string[];
  readonly rejections: readonly CandidateRejection[];
}

export interface RedistributionPlanResult {
  readonly proposals: readonly TransferProposal[];
  readonly rejections: readonly CandidateRejection[];
  readonly recipientDiagnostics: readonly RecipientRedistributionDiagnostic[];
}
