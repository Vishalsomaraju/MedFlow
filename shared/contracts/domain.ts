export type StorageRequirement = 'ambient' | 'refrigerated';
export type SupportedCurrency = 'USD';

export interface Facility {
  readonly id: string;
  readonly name: string;
  readonly region: string;
  readonly hasColdChain: boolean;
  readonly x?: number;
  readonly y?: number;
}

export interface Medicine {
  readonly id: string;
  readonly name: string;
  readonly strength: string;
  readonly dosageForm: string;
  readonly unit: string;
  readonly storageRequirement: StorageRequirement;
  readonly leadTimeDays: number;
  readonly unitCost: number;
}

export interface Batch {
  readonly id: string;
  readonly medicineId: string;
  readonly quantityUnits: number;
  readonly expiryDate: string | null;
}

interface IncomingReceiptBase {
  readonly id: string;
  readonly medicineId: string;
  readonly quantityUnits: number;
  readonly expectedArrivalDate: string;
  readonly batchId?: string;
  readonly expiryDate?: string;
}

export type IncomingReceipt =
  | (IncomingReceiptBase & { readonly status: 'committed' })
  | (IncomingReceiptBase & { readonly status: 'planned' })
  | (IncomingReceiptBase & { readonly status: 'cancelled' });

export interface FacilityMedicineInventory {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly batches: readonly Batch[];
  readonly consumptionHistory: readonly number[];
  readonly incomingReceipts: readonly IncomingReceipt[];
}

export interface TransportRoute {
  readonly fromFacilityId: string;
  readonly toFacilityId: string;
  readonly transitHours: number;
  readonly maxCapacityUnits: number;
  readonly supportsColdChain: boolean;
  readonly transferCost: number;
}

export interface InTransitTransfer {
  readonly id: string;
  readonly sourceFacilityId: string;
  readonly targetFacilityId: string;
  readonly medicineId: string;
  readonly batchId: string;
  readonly batchExpiryDate: string;
  readonly transferUnits: number;
  readonly unit: string;
  readonly transitHours: number;
  readonly handlingBufferHours: number;
  readonly effectiveDeliveryDays: number;
  readonly dispatchedDate: string;
  readonly expectedReadyDate: string;
  readonly transferCost: number;
  readonly currency: SupportedCurrency;
}

export interface ScenarioDataset {
  readonly id: string;
  readonly name: string;
  readonly isSimulated: true;
  readonly referenceDate: string;
  readonly currency: SupportedCurrency;
  readonly version: number;
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly routes: readonly TransportRoute[];
  readonly inventory: readonly FacilityMedicineInventory[];
  readonly inTransitTransfers?: readonly InTransitTransfer[];
}

export type TransferStatus =
  | 'proposed'
  | 'approved'
  | 'dispatched'
  | 'received'
  | 'rejected'
  | 'stale';

export type RiskLevel = 'Critical' | 'Warning' | 'Watch' | 'Healthy' | 'Unknown';
export type ForecastConfidence = 'none' | 'low' | 'medium' | 'high';

export type ReceiptDecisionReason =
  | 'COUNTED_BEFORE_STOCKOUT'
  | 'RECEIPT_NOT_COMMITTED'
  | 'RECEIPT_PAST_DUE'
  | 'RECEIPT_ARRIVES_AFTER_STOCKOUT'
  | 'NO_DEMAND_NO_SHORTAGE';

export interface ReceiptEvaluation {
  readonly receiptId: string;
  readonly status: IncomingReceipt['status'];
  readonly quantityUnits: number;
  readonly expectedArrivalDate: string;
  readonly daysUntilArrival: number;
  readonly counted: boolean;
  readonly reasonCode: ReceiptDecisionReason;
}

export type StockoutReasonCode =
  | 'EMPTY_CONSUMPTION_HISTORY'
  | 'ZERO_FORECAST_DEMAND'
  | 'ZERO_USABLE_STOCK'
  | 'EXPIRED_BATCHES_EXCLUDED'
  | 'UNKNOWN_EXPIRY_STOCK_EXCLUDED'
  | 'SHORT_HISTORY_LOW_CONFIDENCE'
  | 'INBOUND_RECEIPT_EXTENDS_RUNWAY'
  | 'BELOW_CRITICAL_RUNWAY'
  | 'BELOW_LEAD_TIME'
  | 'WITHIN_LEAD_TIME_WARNING_BUFFER'
  | 'WITHIN_WATCH_BUFFER'
  | 'SUFFICIENT_RUNWAY';

export interface StockoutAssumptions {
  readonly referenceDate: string;
  readonly forecastMethod: 'ema';
  readonly emaAlpha: number;
  readonly historyLength: number;
  readonly leadTimeDays: number;
  readonly warningBufferDays: number;
  readonly watchBufferDays: number;
  readonly criticalFloorDays: number;
  readonly criticalLeadTimeFactor: number;
  readonly receiptInclusionRule: 'committed_and_arriving_before_projected_stockout';
}

interface StockoutResultBase {
  readonly facilityId: string;
  readonly medicineId: string;
  readonly usableStockUnits: number;
  readonly expiredStockUnits: number;
  readonly unknownExpiryStockUnits: number;
  readonly leadTimeDays: number;
  readonly safetyBufferDays: number;
  readonly historyLength: number;
  readonly forecastMethod: 'ema';
  readonly alpha: number;
  readonly forecastConfidence: ForecastConfidence;
  readonly countedInboundUnits: number;
  readonly countedReceiptIds: readonly string[];
  readonly ignoredReceipts: readonly ReceiptEvaluation[];
  readonly assumptions: StockoutAssumptions;
  readonly reasonCodes: readonly StockoutReasonCode[];
}

export type StockoutResult =
  | (StockoutResultBase & {
      readonly state: 'unknown_demand';
      readonly forecastDailyDemand: null;
      readonly avgDailyConsumption: null;
      readonly unassistedDaysOfCover: null;
      readonly effectiveDaysOfCover: null;
      readonly projectedStockoutDate: null;
      readonly riskLevel: 'Unknown';
      readonly isAtRisk: false;
    })
  | (StockoutResultBase & {
      readonly state: 'no_demand';
      readonly forecastDailyDemand: 0;
      readonly avgDailyConsumption: number;
      readonly unassistedDaysOfCover: null;
      readonly effectiveDaysOfCover: null;
      readonly projectedStockoutDate: null;
      readonly riskLevel: 'Healthy';
      readonly isAtRisk: false;
    })
  | (StockoutResultBase & {
      readonly state: 'forecasted';
      readonly forecastDailyDemand: number;
      readonly avgDailyConsumption: number;
      readonly unassistedDaysOfCover: number;
      readonly effectiveDaysOfCover: number;
      readonly projectedStockoutDate: string;
      readonly riskLevel: 'Critical' | 'Warning' | 'Watch' | 'Healthy';
      readonly isAtRisk: boolean;
    });

export interface ValidationIssue {
  readonly path: string;
  readonly message: string;
}

export type ValidationResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };
