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

export interface TrustedExplanationFacts {
  readonly scenarioId: string;
  readonly scenarioName: string;
  readonly referenceDate: string;
  readonly currency: string;
  readonly knownIds: readonly string[];
  readonly knownDates: readonly string[];
  readonly knownNumbers: readonly number[];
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
  readonly proposals: readonly {
    readonly id: string;
    readonly sourceFacilityId: string;
    readonly targetFacilityId: string;
    readonly medicineId: string;
    readonly batchId: string;
    readonly transferUnits: number;
    readonly unit: string;
    readonly status: TransferStatus;
    readonly cappedBy: string;
    readonly donorStockAfterUnits: number;
    readonly donorProtectedReserveUnits: number;
    readonly recipientDaysOfCoverBefore: number;
    readonly recipientDaysOfCoverAfter: number;
    readonly wastagePreventedUnits: number;
  }[];
  readonly rejections: readonly {
    readonly sourceFacilityId: string;
    readonly targetFacilityId: string;
    readonly medicineId: string;
    readonly batchId?: string;
    readonly reasonCode: string;
  }[];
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
}
