import type {
  FacilityMedicineInventory,
  ReceiptEvaluation,
} from '@shared/contracts/domain';
import { assertNonNegativeInteger, daysBetweenIsoDates } from './assertions';

export interface ReceiptScheduleResult {
  readonly countedInboundUnits: number;
  readonly countedReceiptIds: readonly string[];
  readonly ignoredReceipts: readonly ReceiptEvaluation[];
}

/**
 * Evaluates incoming receipts deterministically by expected arrival date.
 * Only committed receipts arriving strictly before the running stockout day extend runway.
 */
export function evaluateIncomingReceipts(
  record: FacilityMedicineInventory,
  usableStockUnits: number,
  forecastDailyDemand: number,
  referenceDate: string,
): ReceiptScheduleResult {
  const sorted = [...record.incomingReceipts].sort(
    (a, b) => a.expectedArrivalDate.localeCompare(b.expectedArrivalDate) || a.id.localeCompare(b.id),
  );
  let countedInboundUnits = 0;
  const countedReceiptIds: string[] = [];
  const ignoredReceipts: ReceiptEvaluation[] = [];

  for (const receipt of sorted) {
    if (receipt.medicineId !== record.medicineId) {
      throw new RangeError(
        `Receipt '${receipt.id}' medicineId '${receipt.medicineId}' does not match '${record.medicineId}'.`,
      );
    }
    assertNonNegativeInteger(receipt.quantityUnits, `receipt '${receipt.id}' quantityUnits`);
    const daysUntilArrival = daysBetweenIsoDates(referenceDate, receipt.expectedArrivalDate);

    if (receipt.status !== 'committed') {
      ignoredReceipts.push({
        receiptId: receipt.id,
        status: receipt.status,
        quantityUnits: receipt.quantityUnits,
        expectedArrivalDate: receipt.expectedArrivalDate,
        daysUntilArrival,
        counted: false,
        reasonCode: 'RECEIPT_NOT_COMMITTED',
      });
      continue;
    }
    if (daysUntilArrival < 0) {
      ignoredReceipts.push({
        receiptId: receipt.id,
        status: receipt.status,
        quantityUnits: receipt.quantityUnits,
        expectedArrivalDate: receipt.expectedArrivalDate,
        daysUntilArrival,
        counted: false,
        reasonCode: 'RECEIPT_PAST_DUE',
      });
      continue;
    }
    if (forecastDailyDemand <= 0) {
      ignoredReceipts.push({
        receiptId: receipt.id,
        status: receipt.status,
        quantityUnits: receipt.quantityUnits,
        expectedArrivalDate: receipt.expectedArrivalDate,
        daysUntilArrival,
        counted: false,
        reasonCode: 'NO_DEMAND_NO_SHORTAGE',
      });
      continue;
    }

    const currentRunwayDays = (usableStockUnits + countedInboundUnits) / forecastDailyDemand;
    if (daysUntilArrival < currentRunwayDays) {
      countedInboundUnits += receipt.quantityUnits;
      countedReceiptIds.push(receipt.id);
    } else {
      ignoredReceipts.push({
        receiptId: receipt.id,
        status: receipt.status,
        quantityUnits: receipt.quantityUnits,
        expectedArrivalDate: receipt.expectedArrivalDate,
        daysUntilArrival,
        counted: false,
        reasonCode: 'RECEIPT_ARRIVES_AFTER_STOCKOUT',
      });
    }
  }

  return { countedInboundUnits, countedReceiptIds, ignoredReceipts };
}
