import type {
  TrustedBatchFact,
  TrustedBridgeActionFact,
  TrustedExplanationFacts,
  TrustedInventoryLineFact,
  TrustedProposalFact,
  TrustedRejectionFact,
} from '@shared/contracts/explanation';
import type { NetworkEvaluation } from '@shared/contracts/lifecycle';

export function extractTrustedFacts(evaluation: NetworkEvaluation): TrustedExplanationFacts {
  const { scenario, stockouts, expirySummaries, redistribution, procurement } = evaluation;
  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const invMap = new Map(scenario.inventory.map((i) => [`${i.facilityId}:${i.medicineId}`, i]));
  const expiryMap = new Map(expirySummaries.map((e) => [`${e.facilityId}:${e.medicineId}`, e]));
  const procMap = new Map(procurement.recommendations.map((p) => [`${p.facilityId}:${p.medicineId}`, p]));

  const knownIds = new Set<string>([scenario.id]);
  const knownDates = new Set<string>([scenario.referenceDate]);
  const knownNumbers = new Set<number>([scenario.version]);

  const facilityIds = scenario.facilities.map((f) => f.id);
  const medicineIds = scenario.medicines.map((m) => m.id);
  const batchIds = new Set<string>();

  for (const id of facilityIds) knownIds.add(id);
  for (const m of scenario.medicines) {
    knownIds.add(m.id);
    knownNumbers.add(m.leadTimeDays);
    knownNumbers.add(m.unitCost);
  }
  for (const r of scenario.routes) {
    knownNumbers.add(r.transitHours);
    knownNumbers.add(r.maxCapacityUnits);
    knownNumbers.add(r.transferCost);
  }

  const inventoryLines: TrustedInventoryLineFact[] = stockouts.map((s) => {
    const key = `${s.facilityId}:${s.medicineId}`;
    const med = medMap.get(s.medicineId);
    const inv = invMap.get(key);
    const exp = expiryMap.get(key);
    const proc = procMap.get(key);
    const expBatchMap = new Map((exp?.batches ?? []).map((b) => [b.batchId, b]));

    const lineDates = new Set<string>([scenario.referenceDate]);
    const lineNumbers = new Set<number>([
      s.usableStockUnits,
      s.expiredStockUnits,
      s.leadTimeDays,
      s.historyLength,
      s.countedInboundUnits,
    ]);
    if (s.forecastDailyDemand !== null) lineNumbers.add(s.forecastDailyDemand);
    if (s.avgDailyConsumption !== null) lineNumbers.add(s.avgDailyConsumption);
    if (s.unassistedDaysOfCover !== null) lineNumbers.add(s.unassistedDaysOfCover);
    if (s.effectiveDaysOfCover !== null) lineNumbers.add(s.effectiveDaysOfCover);
    if (proc) {
      lineNumbers.add(proc.inventoryPosition.inventoryPositionUnits);
      lineNumbers.add(proc.inventoryPosition.preStockoutPositionUnits);
      lineNumbers.add(proc.inventoryPosition.committedReceiptsBeforeStockoutUnits);
      lineNumbers.add(proc.inventoryPosition.committedReceiptsAfterStockoutUnits);
      lineNumbers.add(proc.inventoryPosition.pendingProposalsExcludedUnits);
      lineNumbers.add(proc.inventoryPosition.allocatedOutboundUnits);
      lineNumbers.add(proc.recommendedOrderUnits);
      lineNumbers.add(proc.estimatedOrderCost);
      lineNumbers.add(proc.bridgeShortage.bridgeUnits);
      if (proc.reorderPointUnits !== null) lineNumbers.add(proc.reorderPointUnits);
      if (proc.targetStockUnits !== null) lineNumbers.add(proc.targetStockUnits);
      if (proc.orderByDays !== null) lineNumbers.add(proc.orderByDays);
    }

    const batches: TrustedBatchFact[] = (inv?.batches ?? []).map((b) => {
      knownIds.add(b.id);
      batchIds.add(b.id);
      if (b.expiryDate !== null) {
        knownDates.add(b.expiryDate);
        lineDates.add(b.expiryDate);
      }
      lineNumbers.add(b.quantityUnits);
      const batchExp = expBatchMap.get(b.id);
      if (batchExp) {
        if (batchExp.daysUntilExpiry !== null) lineNumbers.add(batchExp.daysUntilExpiry);
        lineNumbers.add(batchExp.atRiskWastageUnits);
        lineNumbers.add(batchExp.estimatedAtRiskValue);
      }
      return {
        batchId: b.id,
        facilityId: s.facilityId,
        medicineId: s.medicineId,
        quantityUnits: b.quantityUnits,
        expiryDate: b.expiryDate,
        atRiskWastageUnits: batchExp?.atRiskWastageUnits ?? 0,
      };
    });

    const receiptArrivalDates: string[] = [];
    for (const r of inv?.incomingReceipts ?? []) {
      knownIds.add(r.id);
      knownDates.add(r.expectedArrivalDate);
      lineDates.add(r.expectedArrivalDate);
      lineNumbers.add(r.quantityUnits);
      receiptArrivalDates.push(r.expectedArrivalDate);
    }
    for (const n of lineNumbers) knownNumbers.add(n);

    return {
      facilityId: s.facilityId,
      medicineId: s.medicineId,
      usableStockUnits: s.usableStockUnits,
      expiredStockUnits: s.expiredStockUnits,
      unit: med?.unit ?? 'units',
      forecastDailyDemand: s.forecastDailyDemand,
      effectiveDaysOfCover: s.effectiveDaysOfCover,
      leadTimeDays: s.leadTimeDays,
      riskLevel: s.riskLevel,
      inventoryPositionUnits: proc?.inventoryPosition.inventoryPositionUnits ?? s.usableStockUnits,
      reorderPointUnits: proc?.reorderPointUnits ?? null,
      targetStockUnits: proc?.targetStockUnits ?? null,
      recommendedOrderUnits: proc?.recommendedOrderUnits ?? 0,
      orderByDays: proc?.orderByDays ?? null,
      estimatedOrderCost: proc?.estimatedOrderCost ?? 0,
      bridgeShortageUnits: proc?.bridgeShortage.bridgeUnits ?? 0,
      receiptArrivalDates,
      batches,
      numbers: [...lineNumbers],
      dates: [...lineDates],
    };
  });

  const proposals: TrustedProposalFact[] = redistribution.proposals.map((p) => {
    knownIds.add(p.id);
    knownDates.add(p.batchExpiryDate);
    knownDates.add(p.expectedReadyDate);
    const propNumbers = [
      p.transferUnits,
      p.donorStockBeforeUnits,
      p.donorStockAfterUnits,
      p.donorProtectedReserveUnits,
      p.recipientStockBeforeUnits,
      p.recipientStockAfterUnits,
      p.recipientDaysOfCoverBefore,
      p.recipientDaysOfCoverAfter,
      p.wastagePreventedUnits,
      p.routeMaxCapacityUnits,
      p.routeRemainingCapacityBefore,
      p.routeRemainingCapacityAfter,
      p.batchDaysUntilExpiry,
      p.transitHours,
      p.handlingBufferHours,
      p.effectiveDeliveryDays,
      p.arrivalMarginBeforeStockoutDays,
      p.expiryRemainingDaysAfterHandling,
      p.transferCost,
      p.feasibilityScore,
    ];
    for (const n of propNumbers) knownNumbers.add(n);
    return {
      id: p.id,
      sourceFacilityId: p.sourceFacilityId,
      targetFacilityId: p.targetFacilityId,
      medicineId: p.medicineId,
      batchId: p.batchId,
      batchExpiryDate: p.batchExpiryDate,
      expectedReadyDate: p.expectedReadyDate,
      transferUnits: p.transferUnits,
      unit: p.unit,
      status: p.status,
      cappedBy: p.cappedBy,
      donorStockBeforeUnits: p.donorStockBeforeUnits,
      donorStockAfterUnits: p.donorStockAfterUnits,
      donorProtectedReserveUnits: p.donorProtectedReserveUnits,
      recipientStockBeforeUnits: p.recipientStockBeforeUnits,
      recipientStockAfterUnits: p.recipientStockAfterUnits,
      recipientDaysOfCoverBefore: p.recipientDaysOfCoverBefore,
      recipientDaysOfCoverAfter: p.recipientDaysOfCoverAfter,
      wastagePreventedUnits: p.wastagePreventedUnits,
      numbers: propNumbers,
      dates: [scenario.referenceDate, p.batchExpiryDate, p.expectedReadyDate],
    };
  });

  const rejections: TrustedRejectionFact[] = redistribution.rejections.map((r) => {
    knownIds.add(r.reasonCode);
    if (r.batchId) knownIds.add(r.batchId);
    const detailNums: number[] = [];
    for (const val of Object.values(r.detailValues)) {
      if (typeof val === 'number' && Number.isFinite(val)) {
        detailNums.push(val);
        knownNumbers.add(val);
      }
    }
    return {
      sourceFacilityId: r.sourceFacilityId,
      targetFacilityId: r.targetFacilityId,
      medicineId: r.medicineId,
      ...(r.batchId ? { batchId: r.batchId } : {}),
      reasonCode: r.reasonCode,
      numbers: detailNums,
    };
  });

  const atRiskFacilities = stockouts
    .filter((s) => s.isAtRisk)
    .map((s) => ({
      facilityId: s.facilityId,
      medicineId: s.medicineId,
      usableStockUnits: s.usableStockUnits,
      unit: medMap.get(s.medicineId)?.unit ?? 'units',
      forecastDailyDemand: s.forecastDailyDemand,
      effectiveDaysOfCover: s.effectiveDaysOfCover,
      leadTimeDays: s.leadTimeDays,
      riskLevel: s.riskLevel,
    }));

  const procurementActions = procurement.actionRequired.map((rec) => ({
    facilityId: rec.facilityId,
    medicineId: rec.medicineId,
    inventoryPositionUnits: rec.inventoryPosition.inventoryPositionUnits,
    reorderPointUnits: rec.reorderPointUnits,
    targetStockUnits: rec.targetStockUnits,
    recommendedOrderUnits: rec.recommendedOrderUnits,
    unit: rec.unit,
    orderByDays: rec.orderByDays,
    estimatedOrderCost: rec.estimatedOrderCost,
  }));

  const bridgeActions: TrustedBridgeActionFact[] = procurement.bridgeActions.map((b) => {
    knownIds.add(b.id);
    if (b.existingReceiptId) knownIds.add(b.existingReceiptId);
    knownDates.add(b.stockoutDate);
    knownDates.add(b.requiredByDate);
    if (b.existingReceiptArrivalDate) knownDates.add(b.existingReceiptArrivalDate);
    const bridgeNums = [
      b.preStockoutRunwayDays,
      b.bridgeUnits,
      b.standardLeadTimeDays,
      b.referenceUnitCost,
      ...(b.existingReceiptArrivalDays !== null ? [b.existingReceiptArrivalDays] : []),
      ...(b.existingReceiptUnits !== null ? [b.existingReceiptUnits] : []),
      ...(b.matchingProposalDeliveryDays !== null ? [b.matchingProposalDeliveryDays] : []),
    ];
    for (const n of bridgeNums) knownNumbers.add(n);
    const bridgeDates = [
      scenario.referenceDate,
      b.stockoutDate,
      b.requiredByDate,
      ...(b.existingReceiptArrivalDate ? [b.existingReceiptArrivalDate] : []),
    ];
    return {
      id: b.id,
      facilityId: b.facilityId,
      medicineId: b.medicineId,
      category: b.category,
      preStockoutRunwayDays: b.preStockoutRunwayDays,
      stockoutDate: b.stockoutDate,
      requiredByDate: b.requiredByDate,
      bridgeUnits: b.bridgeUnits,
      standardLeadTimeDays: b.standardLeadTimeDays,
      existingReceiptId: b.existingReceiptId,
      existingReceiptArrivalDate: b.existingReceiptArrivalDate,
      existingReceiptUnits: b.existingReceiptUnits,
      matchingProposalId: b.matchingProposalId,
      numbers: bridgeNums,
      dates: bridgeDates,
    };
  });

  const networkNumbers = [
    scenario.version,
    atRiskFacilities.length,
    proposals.length,
    procurementActions.length,
    bridgeActions.length,
    procurement.totalEstimatedOrderCost,
  ];
  for (const n of networkNumbers) knownNumbers.add(n);

  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    scenarioVersion: scenario.version,
    referenceDate: scenario.referenceDate,
    currency: scenario.currency,
    knownIds: [...knownIds],
    knownDates: [...knownDates],
    knownNumbers: [...knownNumbers],
    facilityIds,
    medicineIds,
    batchIds: [...batchIds],
    proposalIds: proposals.map((p) => p.id),
    inventoryLines,
    atRiskFacilities,
    proposals,
    rejections,
    procurementActions,
    bridgeActions,
    networkNumbers,
  };
}
