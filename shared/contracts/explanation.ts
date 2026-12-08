import type { ScenarioDataset, TransferStatus } from './domain';

export interface ProposalStatusOverride {
  readonly id: string;
  readonly status: Extract<TransferStatus, 'approved' | 'dispatched' | 'rejected'>;
  readonly scenarioVersion: number;
}

export interface ExplanationRequest {
  readonly scenario: ScenarioDataset;
  readonly proposalOverrides?: readonly ProposalStatusOverride[];
  readonly question?: string;
}

export interface SupplyExplanation {
  readonly summary: string;
  readonly whyAtRisk: readonly string[];
  readonly donorDecisions: readonly string[];
  readonly quantityCaps: readonly string[];
  readonly procurementGuidance: readonly string[];
  readonly generatedBy: 'deterministic' | 'gemini';
  readonly fallbackReason?: string;
  readonly cached: boolean;
}

export interface TrustedBatchFact {
  readonly batchId: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly quantityUnits: number;
  readonly expiryDate: string | null;
  readonly atRiskWastageUnits: number;
}

export interface TrustedInventoryLineFact {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly usableStockUnits: number;
  readonly expiredStockUnits: number;
  readonly unit: string;
  readonly forecastDailyDemand: number | null;
  readonly effectiveDaysOfCover: number | null;
  readonly leadTimeDays: number;
  readonly riskLevel: string;
  readonly inventoryPositionUnits: number;
  readonly reorderPointUnits: number | null;
  readonly targetStockUnits: number | null;
  readonly recommendedOrderUnits: number;
  readonly orderByDays: number | null;
  readonly estimatedOrderCost: number;
  readonly bridgeShortageUnits: number;
  readonly receiptArrivalDates: readonly string[];
  readonly batches: readonly TrustedBatchFact[];
  readonly numbers: readonly number[];
  readonly dates: readonly string[];
}

export interface TrustedProposalFact {
  readonly id: string;
  readonly sourceFacilityId: string;
  readonly targetFacilityId: string;
  readonly medicineId: string;
  readonly batchId: string;
  readonly batchExpiryDate: string;
  readonly expectedReadyDate: string;
  readonly transferUnits: number;
  readonly unit: string;
  readonly status: TransferStatus;
  readonly cappedBy: string;
  readonly donorStockBeforeUnits: number;
  readonly donorStockAfterUnits: number;
  readonly donorProtectedReserveUnits: number;
  readonly recipientStockBeforeUnits: number;
  readonly recipientStockAfterUnits: number;
  readonly recipientDaysOfCoverBefore: number;
  readonly recipientDaysOfCoverAfter: number;
  readonly wastagePreventedUnits: number;
  readonly numbers: readonly number[];
  readonly dates: readonly string[];
}

export interface TrustedRejectionFact {
  readonly sourceFacilityId: string;
  readonly targetFacilityId: string;
  readonly medicineId: string;
  readonly batchId?: string;
  readonly reasonCode: string;
  readonly numbers: readonly number[];
}

export interface TrustedBridgeActionFact {
  readonly id: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly category: string;
  readonly preStockoutRunwayDays: number;
  readonly stockoutDate: string;
  readonly requiredByDate: string;
  readonly bridgeUnits: number;
  readonly standardLeadTimeDays: number;
  readonly existingReceiptId: string | null;
  readonly existingReceiptArrivalDate: string | null;
  readonly existingReceiptUnits: number | null;
  readonly matchingProposalId: string | null;
  readonly numbers: readonly number[];
  readonly dates: readonly string[];
}

export interface TrustedExplanationFacts {
  readonly scenarioId: string;
  readonly scenarioName: string;
  readonly scenarioVersion: number;
  readonly referenceDate: string;
  readonly currency: string;
  readonly knownIds: readonly string[];
  readonly knownDates: readonly string[];
  readonly knownNumbers: readonly number[];
  readonly facilityIds: readonly string[];
  readonly medicineIds: readonly string[];
  readonly batchIds: readonly string[];
  readonly proposalIds: readonly string[];
  readonly inventoryLines: readonly TrustedInventoryLineFact[];
  readonly atRiskFacilities: readonly {
    readonly facilityId: string;
    readonly medicineId: string;
    readonly usableStockUnits: number;
    readonly unit: string;
    readonly forecastDailyDemand: number | null;
    readonly effectiveDaysOfCover: number | null;
    readonly leadTimeDays: number;
    readonly riskLevel: string;
  }[];
  readonly proposals: readonly TrustedProposalFact[];
  readonly rejections: readonly TrustedRejectionFact[];
  readonly procurementActions: readonly {
    readonly facilityId: string;
    readonly medicineId: string;
    readonly inventoryPositionUnits: number;
    readonly reorderPointUnits: number | null;
    readonly targetStockUnits: number | null;
    readonly recommendedOrderUnits: number;
    readonly unit: string;
    readonly orderByDays: number | null;
    readonly estimatedOrderCost: number;
  }[];
  readonly bridgeActions: readonly TrustedBridgeActionFact[];
  readonly networkNumbers: readonly number[];
}
