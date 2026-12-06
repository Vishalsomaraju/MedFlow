import type { TrustedExplanationFacts } from '@shared/contracts/explanation';
import type { NetworkEvaluation } from '@shared/contracts/lifecycle';

export function extractTrustedFacts(evaluation: NetworkEvaluation): TrustedExplanationFacts {
  const { scenario, stockouts, redistribution, procurement } = evaluation;
  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));

  const knownIds = new Set<string>([scenario.id]);
  const knownDates = new Set<string>([scenario.referenceDate]);
  const knownNumbers = new Set<number>([scenario.version, 0, 1]);

  for (const f of scenario.facilities) knownIds.add(f.id);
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
  for (const inv of scenario.inventory) {
    for (const b of inv.batches) {
      knownIds.add(b.id);
      knownDates.add(b.expiryDate);
      knownNumbers.add(b.quantityUnits);
    }
  }

  const atRiskFacilities = stockouts
    .filter((s) => s.isAtRisk)
    .map((s) => {
      const med = medMap.get(s.medicineId);
      knownNumbers.add(s.usableStockUnits);
      knownNumbers.add(s.leadTimeDays);
      if (s.forecastDailyDemand !== null) knownNumbers.add(s.forecastDailyDemand);
      if (s.effectiveDaysOfCover !== null) knownNumbers.add(s.effectiveDaysOfCover);
      return {
        facilityId: s.facilityId,
        medicineId: s.medicineId,
        usableStockUnits: s.usableStockUnits,
        unit: med?.unit ?? 'units',
        forecastDailyDemand: s.forecastDailyDemand,
        effectiveDaysOfCover: s.effectiveDaysOfCover,
        leadTimeDays: s.leadTimeDays,
        riskLevel: s.riskLevel,
      };
    });

  const proposals = redistribution.proposals.map((p) => {
    knownIds.add(p.id);
    knownDates.add(p.expectedReadyDate);
    for (const n of [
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
      p.batchDaysUntilExpiry,
      p.transitHours,
      p.effectiveDeliveryDays,
      p.arrivalMarginBeforeStockoutDays,
      p.expiryRemainingDaysAfterHandling,
      p.transferCost,
      p.feasibilityScore,
    ]) {
      knownNumbers.add(n);
    }
    return {
      id: p.id,
      sourceFacilityId: p.sourceFacilityId,
      targetFacilityId: p.targetFacilityId,
      medicineId: p.medicineId,
      batchId: p.batchId,
      transferUnits: p.transferUnits,
      unit: p.unit,
      status: p.status,
      cappedBy: p.cappedBy,
      donorStockAfterUnits: p.donorStockAfterUnits,
      donorProtectedReserveUnits: p.donorProtectedReserveUnits,
      recipientDaysOfCoverBefore: p.recipientDaysOfCoverBefore,
      recipientDaysOfCoverAfter: p.recipientDaysOfCoverAfter,
      wastagePreventedUnits: p.wastagePreventedUnits,
    };
  });

  const rejections = redistribution.rejections.map((r) => {
    knownIds.add(r.reasonCode);
    if (r.batchId) knownIds.add(r.batchId);
    for (const val of Object.values(r.detailValues)) {
      if (typeof val === 'number') knownNumbers.add(val);
    }
    return {
      sourceFacilityId: r.sourceFacilityId,
      targetFacilityId: r.targetFacilityId,
      medicineId: r.medicineId,
      ...(r.batchId ? { batchId: r.batchId } : {}),
      reasonCode: r.reasonCode,
    };
  });

  const procurementActions = procurement.actionRequired.map((rec) => {
    knownNumbers.add(rec.inventoryPosition.inventoryPositionUnits);
    if (rec.reorderPointUnits !== null) knownNumbers.add(rec.reorderPointUnits);
    if (rec.targetStockUnits !== null) knownNumbers.add(rec.targetStockUnits);
    knownNumbers.add(rec.recommendedOrderUnits);
    if (rec.orderByDays !== null) knownNumbers.add(rec.orderByDays);
    knownNumbers.add(rec.estimatedOrderCost);
    return {
      facilityId: rec.facilityId,
      medicineId: rec.medicineId,
      inventoryPositionUnits: rec.inventoryPosition.inventoryPositionUnits,
      reorderPointUnits: rec.reorderPointUnits,
      targetStockUnits: rec.targetStockUnits,
      recommendedOrderUnits: rec.recommendedOrderUnits,
      unit: rec.unit,
      orderByDays: rec.orderByDays,
      estimatedOrderCost: rec.estimatedOrderCost,
    };
  });

  knownNumbers.add(atRiskFacilities.length);
  knownNumbers.add(proposals.length);
  knownNumbers.add(procurementActions.length);
  knownNumbers.add(procurement.totalEstimatedOrderCost);

  return {
    scenarioId: scenario.id,
    scenarioName: scenario.name,
    referenceDate: scenario.referenceDate,
    currency: scenario.currency,
    knownIds: [...knownIds],
    knownDates: [...knownDates],
    knownNumbers: [...knownNumbers],
    atRiskFacilities,
    proposals,
    rejections,
    procurementActions,
  };
}
