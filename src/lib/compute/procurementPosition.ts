import type {
  FacilityMedicineInventory,
  InTransitTransfer,
  StockoutResult,
} from '@shared/contracts/domain';
import type {
  BridgeShortageProjection,
  InventoryPositionBreakdown,
  ProcurementReasonCode,
} from '@shared/contracts/procurement';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { daysBetweenIsoDates, roundTo } from './assertions';

interface ScheduledInboundEvent {
  readonly kind: 'receipt' | 'transfer';
  readonly id: string;
  readonly arrivalDays: number;
  readonly expectedDate: string;
  readonly quantityUnits: number;
}

export interface PostStockoutReceiptDetail {
  readonly id: string;
  readonly expectedArrivalDate: string;
  readonly arrivalDays: number;
  readonly quantityUnits: number;
}

export interface TimePhasedSupplyProjection {
  readonly breakdown: InventoryPositionBreakdown;
  readonly earliestPostStockoutArrivalDays: number | null;
  readonly earliestPostStockoutReceipt: PostStockoutReceiptDetail | null;
  readonly boundaryArrivalAtStockout: boolean;
  readonly preStockoutRunwayDays: number | null;
  readonly targetHorizonDays: number;
}

export function computeTimePhasedSupply(
  record: FacilityMedicineInventory,
  stockout: StockoutResult,
  proposals: readonly TransferProposal[],
  referenceDate: string,
  targetHorizonDays: number,
  inTransitTransfers: readonly InTransitTransfer[] = [],
): TimePhasedSupplyProjection {
  let pendingProposalsExcludedUnits = 0;
  let allocatedOutboundUnits = 0;
  const inboundEvents: ScheduledInboundEvent[] = [];
  const inTransitIds = new Set<string>(inTransitTransfers.map((t) => t.id));
  const seenInboundTransferIds = new Set<string>();

  for (const receipt of record.incomingReceipts) {
    if (receipt.status !== 'committed' || receipt.medicineId !== record.medicineId) continue;
    const arrivalDays = daysBetweenIsoDates(referenceDate, receipt.expectedArrivalDate);
    if (arrivalDays >= 0 && arrivalDays <= targetHorizonDays) {
      inboundEvents.push({
        kind: 'receipt',
        id: receipt.id,
        arrivalDays,
        expectedDate: receipt.expectedArrivalDate,
        quantityUnits: receipt.quantityUnits,
      });
    }
  }

  for (const xfer of inTransitTransfers) {
    if (xfer.medicineId !== record.medicineId || xfer.targetFacilityId !== record.facilityId) continue;
    seenInboundTransferIds.add(xfer.id);
    const arrivalDays =
      xfer.dispatchedDate === referenceDate
        ? xfer.effectiveDeliveryDays
        : Math.max(0, daysBetweenIsoDates(referenceDate, xfer.expectedReadyDate));
    if (arrivalDays >= 0 && arrivalDays <= targetHorizonDays) {
      inboundEvents.push({
        kind: 'transfer',
        id: xfer.id,
        arrivalDays,
        expectedDate: xfer.expectedReadyDate,
        quantityUnits: xfer.transferUnits,
      });
    }
  }

  for (const proposal of proposals) {
    if (proposal.medicineId !== record.medicineId) continue;
    if (proposal.targetFacilityId === record.facilityId) {
      if ((proposal.status === 'approved' || proposal.status === 'dispatched') && !seenInboundTransferIds.has(proposal.id)) {
        if (proposal.effectiveDeliveryDays >= 0 && proposal.effectiveDeliveryDays <= targetHorizonDays) {
          inboundEvents.push({
            kind: 'transfer',
            id: proposal.id,
            arrivalDays: proposal.effectiveDeliveryDays,
            expectedDate: proposal.expectedReadyDate,
            quantityUnits: proposal.transferUnits,
          });
        }
      } else if (proposal.status === 'proposed') {
        pendingProposalsExcludedUnits += proposal.transferUnits;
      }
    }
    const isPhysicallyInTransit = proposal.status === 'dispatched' && inTransitIds.has(proposal.id);
    if (
      proposal.sourceFacilityId === record.facilityId &&
      !isPhysicallyInTransit &&
      (proposal.status === 'proposed' || proposal.status === 'approved' || proposal.status === 'dispatched')
    ) {
      allocatedOutboundUnits += proposal.transferUnits;
    }
  }

  inboundEvents.sort((a, b) => a.arrivalDays - b.arrivalDays || a.id.localeCompare(b.id));

  const demand = stockout.state === 'forecasted' ? stockout.forecastDailyDemand : 0;
  const netOnHand = Math.max(0, stockout.usableStockUnits - allocatedOutboundUnits);

  let runningPreStockoutSupply = netOnHand;
  let committedReceiptsBeforeStockoutUnits = 0;
  let committedReceiptsAfterStockoutUnits = 0;
  let approvedTransfersBeforeStockoutUnits = 0;
  let approvedTransfersAfterStockoutUnits = 0;
  let earliestPostStockoutArrivalDays: number | null = null;
  let earliestPostStockoutReceipt: PostStockoutReceiptDetail | null = null;
  let boundaryArrivalAtStockout = false;

  for (const event of inboundEvents) {
    if (demand > 0) {
      const runningRunway = runningPreStockoutSupply / demand;
      if (event.arrivalDays < runningRunway - 1e-9) {
        runningPreStockoutSupply += event.quantityUnits;
        if (event.kind === 'receipt') committedReceiptsBeforeStockoutUnits += event.quantityUnits;
        else approvedTransfersBeforeStockoutUnits += event.quantityUnits;
        continue;
      }
      if (Math.abs(event.arrivalDays - runningRunway) <= 1e-9) {
        boundaryArrivalAtStockout = true;
      }
      if (earliestPostStockoutArrivalDays === null || event.arrivalDays < earliestPostStockoutArrivalDays) {
        earliestPostStockoutArrivalDays = event.arrivalDays;
      }
      if (
        event.kind === 'receipt' &&
        (earliestPostStockoutReceipt === null || event.arrivalDays < earliestPostStockoutReceipt.arrivalDays)
      ) {
        earliestPostStockoutReceipt = {
          id: event.id,
          expectedArrivalDate: event.expectedDate,
          arrivalDays: event.arrivalDays,
          quantityUnits: event.quantityUnits,
        };
      }
    } else if (event.arrivalDays === 0) {
      // Zero/unknown demand on-hand vs future horizon receipts stay cleanly accounted without inventing shortage timing
      if (event.kind === 'receipt') committedReceiptsAfterStockoutUnits += event.quantityUnits;
      else approvedTransfersAfterStockoutUnits += event.quantityUnits;
      continue;
    }

    if (event.kind === 'receipt') committedReceiptsAfterStockoutUnits += event.quantityUnits;
    else approvedTransfersAfterStockoutUnits += event.quantityUnits;
  }

  const preStockoutPositionUnits = Math.max(
    0,
    stockout.usableStockUnits +
      committedReceiptsBeforeStockoutUnits +
      approvedTransfersBeforeStockoutUnits -
      allocatedOutboundUnits,
  );

  const totalHorizonReceipts = committedReceiptsBeforeStockoutUnits + committedReceiptsAfterStockoutUnits;
  const approvedOrDispatchedInboundUnits = approvedTransfersBeforeStockoutUnits + approvedTransfersAfterStockoutUnits;
  const inventoryPositionUnits = Math.max(
    0,
    stockout.usableStockUnits + totalHorizonReceipts + approvedOrDispatchedInboundUnits - allocatedOutboundUnits,
  );

  const preStockoutRunwayDays =
    stockout.state === 'forecasted' ? roundTo(preStockoutPositionUnits / demand, 2) : null;

  return {
    breakdown: {
      usableOnHandUnits: stockout.usableStockUnits,
      committedReceiptsBeforeStockoutUnits,
      committedReceiptsAfterStockoutUnits,
      approvedTransfersBeforeStockoutUnits,
      approvedTransfersAfterStockoutUnits,
      committedReceiptsBeforeNeedUnits: committedReceiptsBeforeStockoutUnits,
      approvedOrDispatchedInboundUnits,
      pendingProposalsExcludedUnits,
      allocatedOutboundUnits,
      expiredStockExcludedUnits: stockout.expiredStockUnits,
      preStockoutPositionUnits,
      inventoryPositionUnits,
    },
    earliestPostStockoutArrivalDays,
    earliestPostStockoutReceipt,
    boundaryArrivalAtStockout,
    preStockoutRunwayDays,
    targetHorizonDays,
  };
}

export function evaluateBridgeShortage(
  projection: TimePhasedSupplyProjection,
  forecastDailyDemand: number,
  leadTimeDays: number,
  needsReorder: boolean,
): BridgeShortageProjection {
  const preRunway = projection.preStockoutRunwayDays;
  if (preRunway === null || forecastDailyDemand <= 0) {
    return {
      required: false,
      bridgeUnits: 0,
      preStockoutRunwayDays: preRunway,
      nextArrivalDays: projection.earliestPostStockoutArrivalDays,
      boundaryArrivalAtStockout: projection.boundaryArrivalAtStockout,
    };
  }

  const nextArrival = projection.earliestPostStockoutArrivalDays;
  let coverageGapEndDays: number | null = null;
  if (nextArrival !== null && (!needsReorder || nextArrival <= leadTimeDays)) {
    coverageGapEndDays = nextArrival;
  } else if (preRunway < leadTimeDays - 1e-9) {
    coverageGapEndDays = leadTimeDays;
  }

  const gapDays = coverageGapEndDays !== null ? Math.max(0, coverageGapEndDays - preRunway) : 0;
  const bridgeUnits = gapDays > 1e-9 ? Math.ceil(gapDays * forecastDailyDemand) : 0;

  return {
    required: bridgeUnits > 0,
    bridgeUnits,
    preStockoutRunwayDays: preRunway,
    nextArrivalDays: nextArrival,
    boundaryArrivalAtStockout: projection.boundaryArrivalAtStockout,
  };
}

export function appendSupplyPositionReasons(
  pos: InventoryPositionBreakdown,
  bridge: BridgeShortageProjection,
  reasons: ProcurementReasonCode[],
): void {
  if (pos.committedReceiptsBeforeStockoutUnits > 0) reasons.push('COMMITTED_RECEIPT_COUNTED');
  if (pos.committedReceiptsAfterStockoutUnits > 0) reasons.push('COMMITTED_RECEIPT_AFTER_STOCKOUT');
  if (bridge.boundaryArrivalAtStockout) reasons.push('RECEIPT_AT_STOCKOUT_BOUNDARY');
  if (bridge.required) reasons.push('BRIDGE_SHORTAGE_REQUIRED');
  if (pos.approvedOrDispatchedInboundUnits > 0) reasons.push('APPROVED_TRANSFER_COUNTED');
  if (pos.pendingProposalsExcludedUnits > 0) reasons.push('PENDING_PROPOSALS_EXCLUDED');
  if (pos.allocatedOutboundUnits > 0) reasons.push('OUTBOUND_ALLOCATION_SUBTRACTED');
}
