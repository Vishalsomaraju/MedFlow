import type {
  ForecastConfidence,
  StorageRequirement,
  SupportedCurrency,
  TransferStatus,
} from '@shared/contracts/domain';
import type { ExpiryAction } from '@shared/contracts/expiry';
import type { BridgeActionCategory } from '@shared/contracts/procurement';
import type { RejectionReasonCode, TransferCapReason } from '@shared/contracts/redistribution';

const CURRENCY_FORMATTERS = new Map<string, Intl.NumberFormat>();

export function formatCurrency(amount: number, currency: SupportedCurrency = 'USD'): string {
  const decimals = Number.isInteger(amount) ? 0 : 2;
  const cacheKey = `${currency}:${decimals}`;
  let fmt = CURRENCY_FORMATTERS.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    CURRENCY_FORMATTERS.set(cacheKey, fmt);
  }
  return fmt.format(amount);
}

export function formatDays(days: number | null): string {
  if (days === null) return 'N/A';
  return `${days.toFixed(1)} d`;
}

export function formatDemand(demand: number | null, unit: string): string {
  if (demand === null) return 'Unknown';
  return `${demand.toFixed(2)} ${unit}/d`;
}

export function formatConfidence(confidence: ForecastConfidence): string {
  switch (confidence) {
    case 'none':
      return 'No history';
    case 'low':
      return 'Low (<7d)';
    case 'medium':
      return 'Medium (7–13d)';
    case 'high':
      return 'High (14d+)';
  }
}

export function formatStorageRequirement(req: StorageRequirement): string {
  return req === 'refrigerated' ? 'Refrigerated (2–8°C)' : 'Ambient';
}

export function formatTransferStatus(status: TransferStatus): string {
  switch (status) {
    case 'proposed':
      return 'Proposed (Simulated)';
    case 'approved':
      return 'Approved (Simulated)';
    case 'dispatched':
      return 'Dispatched (Simulated)';
    case 'received':
      return 'Received (Simulated)';
    case 'rejected':
      return 'Rejected (Simulated)';
    case 'stale':
      return 'Stale (Recalculate)';
  }
}

export function formatExpiryAction(action: ExpiryAction): string {
  switch (action) {
    case 'QuarantineExpired':
      return 'Quarantine Expired';
    case 'VerifyBatchExpiry':
      return 'Verify Batch Expiry';
    case 'UrgentIntervention':
      return 'Urgent Intervention';
    case 'RedistributeBeforeExpiry':
      return 'Redistribute Before Expiry';
    case 'PrioritizeFefo':
      return 'Prioritize FEFO';
    case 'NormalRotation':
      return 'Normal Rotation';
    case 'ReviewDemandHistory':
      return 'Review Demand History';
  }
}

export function formatBridgeCategory(category: BridgeActionCategory): string {
  switch (category) {
    case 'emergency_redistribution':
      return 'Emergency Redistribution';
    case 'expedite_existing_receipt':
      return 'Expedite Existing Receipt';
    case 'emergency_bridge_procurement':
      return 'Emergency Bridge Procurement';
  }
}

export function formatCapReason(reason: TransferCapReason): string {
  switch (reason) {
    case 'recipient_gap':
      return 'Recipient target gap';
    case 'donor_surplus':
      return 'Donor available surplus';
    case 'batch_quantity':
      return 'Selected batch quantity';
    case 'route_capacity':
      return 'Route capacity limit';
  }
}

export function formatRejectionReason(code: RejectionReasonCode): string {
  switch (code) {
    case 'IDENTITY_MISMATCH':
      return 'Medicine identity mismatch';
    case 'SAME_FACILITY':
      return 'Source and destination are identical';
    case 'TARGET_STORAGE_UNAVAILABLE':
      return 'Destination lacks cold-chain storage';
    case 'UNKNOWN_DONOR_DEMAND':
      return 'Donor demand history unavailable';
    case 'INSUFFICIENT_SURPLUS':
      return 'No donor surplus above protected reserve';
    case 'DONOR_RESERVE_BREACH':
      return 'Remaining surplus already allocated';
    case 'NO_ROUTE':
      return 'No directed courier route exists';
    case 'COLD_CHAIN_UNSUPPORTED':
      return 'Route does not support cold-chain';
    case 'ROUTE_CAPACITY_EXCEEDED':
      return 'Route capacity exhausted';
    case 'ARRIVAL_AFTER_STOCKOUT':
      return 'Arrival + margin exceeds recipient stockout runway';
    case 'NO_ELIGIBLE_BATCHES':
      return 'No eligible batches available';
    case 'BATCH_EXPIRED':
      return 'Batch already expired';
    case 'BATCH_EXPIRY_UNKNOWN':
      return 'Batch expiry date unknown';
    case 'BATCH_QUANTITY_TOO_LOW':
      return 'Batch quantity below minimum';
    case 'BATCH_EXPIRES_BEFORE_ARRIVAL':
      return 'Batch expires before post-handling shelf-life minimum';
    case 'BATCH_ALREADY_RESERVED':
      return 'Batch units already reserved';
    case 'BELOW_MIN_TRANSFER_UNITS':
      return 'Below minimum transfer quantity';
  }
}
