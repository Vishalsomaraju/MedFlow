import type { RiskLevel, SupportedCurrency } from './domain';

export type ProcurementReasonCode =
  | 'EMPTY_CONSUMPTION_HISTORY'
  | 'ZERO_FORECAST_DEMAND'
  | 'AT_OR_BELOW_ROP'
  | 'ABOVE_ROP'
  | 'COMMITTED_RECEIPT_COUNTED'
  | 'COMMITTED_RECEIPT_AFTER_STOCKOUT'
  | 'RECEIPT_AT_STOCKOUT_BOUNDARY'
  | 'BRIDGE_SHORTAGE_REQUIRED'
  | 'APPROVED_TRANSFER_COUNTED'
  | 'PENDING_PROPOSALS_EXCLUDED'
  | 'OUTBOUND_ALLOCATION_SUBTRACTED'
  | 'IMMEDIATE_ORDER_REQUIRED';

export interface InventoryPositionBreakdown {
  readonly usableOnHandUnits: number;
  readonly committedReceiptsBeforeStockoutUnits: number;
  readonly committedReceiptsAfterStockoutUnits: number;
  readonly approvedTransfersBeforeStockoutUnits: number;
  readonly approvedTransfersAfterStockoutUnits: number;
  /** Backwards-compatible pre-stockout committed receipt sum (= committedReceiptsBeforeStockoutUnits). */
  readonly committedReceiptsBeforeNeedUnits: number;
  /** Sum of approved/dispatched inbound transfers within target-stock procurement horizon. */
  readonly approvedOrDispatchedInboundUnits: number;
  readonly pendingProposalsExcludedUnits: number;
  readonly allocatedOutboundUnits: number;
  readonly expiredStockExcludedUnits: number;
  readonly preStockoutPositionUnits: number;
  readonly inventoryPositionUnits: number;
}

export interface BridgeShortageProjection {
  readonly required: boolean;
  readonly bridgeUnits: number;
  readonly preStockoutRunwayDays: number | null;
  readonly nextArrivalDays: number | null;
  readonly boundaryArrivalAtStockout: boolean;
}

export interface ProcurementAssumptions {
  readonly referenceDate: string;
  readonly currency: SupportedCurrency;
  readonly replenishmentMethod: 'target_stock_horizon';
  readonly leadTimeDays: number;
  readonly safetyStockDays: number;
  readonly targetCoverageDays: number;
  readonly procurementHorizonDays: number;
  readonly pendingProposalsCountedAsSupply: false;
}

export interface ProcurementRecommendation {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly state: 'unknown_demand' | 'no_demand' | 'evaluated';
  readonly forecastDailyDemand: number | null;
  readonly inventoryPosition: InventoryPositionBreakdown;
  readonly bridgeShortage: BridgeShortageProjection;
  readonly reorderPointUnits: number | null;
  readonly targetStockUnits: number | null;
  readonly recommendedOrderUnits: number;
  readonly unit: string;
  readonly leadTimeDays: number;
  readonly orderByDays: number | null;
  readonly estimatedOrderCost: number;
  readonly currency: SupportedCurrency;
  readonly needsReorder: boolean;
  readonly urgency: RiskLevel;
  readonly reasonCodes: readonly ProcurementReasonCode[];
  readonly assumptions: ProcurementAssumptions;
}

export type BridgeActionCategory =
  | 'expedite_existing_receipt'
  | 'emergency_redistribution'
  | 'emergency_bridge_procurement';

export interface BridgeShortageAction {
  readonly id: string;
  readonly facilityId: string;
  readonly medicineId: string;
  readonly category: BridgeActionCategory;
  readonly urgency: 'Critical';
  readonly preStockoutRunwayDays: number;
  readonly stockoutDate: string;
  readonly requiredByDate: string;
  readonly bridgeUnits: number;
  readonly unit: string;
  readonly existingReceiptId: string | null;
  readonly existingReceiptArrivalDate: string | null;
  readonly existingReceiptArrivalDays: number | null;
  readonly existingReceiptUnits: number | null;
  readonly matchingProposalId: string | null;
  readonly matchingProposalDeliveryDays: number | null;
  readonly standardLeadTimeDays: number;
  readonly leadTimeFeasibleWithoutExpedite: boolean;
  readonly verificationStatus: 'verified' | 'requires_human_confirmation';
  readonly estimatedEmergencyCost: null;
  readonly referenceUnitCost: number;
  readonly suggestedResponse: string;
}

export interface ProcurementPlanResult {
  readonly recommendations: readonly ProcurementRecommendation[];
  readonly actionRequired: readonly ProcurementRecommendation[];
  readonly bridgeActions: readonly BridgeShortageAction[];
  readonly totalEstimatedOrderCost: number;
  readonly currency: SupportedCurrency;
}
