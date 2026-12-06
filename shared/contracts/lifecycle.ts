import type { ScenarioDataset, StockoutResult, TransferStatus } from './domain';
import type { BatchExpiryAssessment, FacilityMedicineExpirySummary } from './expiry';
import type { ProcurementPlanResult } from './procurement';
import type { RedistributionPlanResult, TransferProposal } from './redistribution';

export type TransferAction = 'approve' | 'dispatch' | 'receive' | 'reject';

export type TransferTransitionErrorCode =
  | 'PROPOSAL_NOT_FOUND'
  | 'STALE_PROPOSAL_VERSION'
  | 'ILLEGAL_STATUS_TRANSITION'
  | 'INVALID_SCENARIO_STATE'
  | 'CONSTRAINT_VIOLATION'
  | 'BATCH_PROVENANCE_CONFLICT'
  | 'CONSERVATION_VIOLATION';

export interface NetworkEvaluation {
  readonly scenario: ScenarioDataset;
  readonly stockouts: readonly StockoutResult[];
  readonly expirySummaries: readonly FacilityMedicineExpirySummary[];
  readonly expiryBatches: readonly BatchExpiryAssessment[];
  readonly redistribution: RedistributionPlanResult;
  readonly procurement: ProcurementPlanResult;
}

export type TransferTransitionResult =
  | {
      readonly ok: true;
      readonly idempotentNoOp: boolean;
      readonly previousStatus: TransferStatus;
      readonly nextStatus: TransferStatus;
      readonly updatedProposal: TransferProposal;
      readonly proposals: readonly TransferProposal[];
      readonly evaluation: NetworkEvaluation;
    }
  | {
      readonly ok: false;
      readonly code: TransferTransitionErrorCode;
      readonly message: string;
      readonly proposals: readonly TransferProposal[];
    };
