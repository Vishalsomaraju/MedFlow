import type { SupplyExplanation } from '@shared/contracts/explanation';
import type { NetworkEvaluation } from '@shared/contracts/lifecycle';
import { extractTrustedFacts } from './trustedFacts';

export function generateDeterministicExplanation(
  evaluation: NetworkEvaluation,
  fallbackReason?: string,
): SupplyExplanation {
  const facts = extractTrustedFacts(evaluation);

  const summary =
    facts.atRiskFacilities.length === 0
      ? `${facts.scenarioName}: No facilities are currently below replenishment lead-time safety thresholds.`
      : `${facts.scenarioName}: ${facts.atRiskFacilities.length} at-risk supply line(s), ${facts.proposals.length} safe transfer proposal(s), and ${facts.procurementActions.length} procurement order(s) identified.`;

  const whyAtRisk =
    facts.atRiskFacilities.length === 0
      ? ['All monitored facility-medicine lines exceed replenishment lead time plus warning buffer.']
      : facts.atRiskFacilities.slice(0, 6).map(
          (item) =>
            `${item.facilityId} holds ${item.usableStockUnits} ${item.unit} of ${item.medicineId} (${item.effectiveDaysOfCover ?? 0}d cover vs ${item.leadTimeDays}d lead time, EMA ${item.forecastDailyDemand ?? 0}/d) — ${item.riskLevel}.`,
        );

  const donorDecisions: string[] = [
    ...facts.proposals.slice(0, 6).map(
      (p) =>
        `Passed: ${p.sourceFacilityId} can transfer ${p.transferUnits} ${p.unit} of ${p.medicineId} (Batch ${p.batchId}) to ${p.targetFacilityId}, preserving reserve (${p.donorStockAfterUnits} >= ${p.donorProtectedReserveUnits}) and lifting cover ${p.recipientDaysOfCoverBefore}d -> ${p.recipientDaysOfCoverAfter}d.`,
    ),
    ...facts.rejections.slice(0, 6).map(
      (r) =>
        `Rejected: ${r.sourceFacilityId} -> ${r.targetFacilityId} (${r.medicineId}${r.batchId ? `, Batch ${r.batchId}` : ''}) failed ${r.reasonCode}.`,
    ),
  ];
  if (donorDecisions.length === 0) {
    donorDecisions.push('No inter-facility transfers were required or triggered.');
  }

  const quantityCaps =
    facts.proposals.length === 0
      ? ['No transfer quantities allocated because no candidate donor satisfied all 11 safety constraints.']
      : facts.proposals.slice(0, 6).map(
          (p) =>
            `${p.id}: capped at ${p.transferUnits} ${p.unit} by ${p.cappedBy} (saves ${p.wastagePreventedUnits} expiring ${p.unit}).`,
        );

  const bridgeGuidance = facts.bridgeActions.slice(0, 3).map((b) =>
    b.existingReceiptId && b.existingReceiptArrivalDate
      ? `Bridge needed (${b.facilityId} ${b.medicineId}): bridge ${b.bridgeUnits} units by ${b.requiredByDate} (runway ${b.preStockoutRunwayDays}d vs ${b.standardLeadTimeDays}d lead time; expedite ${b.existingReceiptId} due ${b.existingReceiptArrivalDate}).`
      : `Bridge needed (${b.facilityId} ${b.medicineId}): bridge ${b.bridgeUnits} units by ${b.requiredByDate} (runway ${b.preStockoutRunwayDays}d vs ${b.standardLeadTimeDays}d lead time).`,
  );
  const regularGuidance = facts.procurementActions.slice(0, 4).map(
    (rec) =>
      `${rec.facilityId} ${rec.medicineId}: inventory position ${rec.inventoryPositionUnits} <= ROP ${rec.reorderPointUnits}; order ${rec.recommendedOrderUnits} ${rec.unit} to reach target ${rec.targetStockUnits} (order within ${rec.orderByDays ?? 0}d, est. ${facts.currency} ${rec.estimatedOrderCost}).`,
  );
  const combinedProcurement = [...bridgeGuidance, ...regularGuidance].slice(0, 6);
  const procurementGuidance =
    combinedProcurement.length === 0
      ? ['No immediate target-stock replenishment orders or bridge shortages required under current inventory positions.']
      : combinedProcurement;

  return {
    summary,
    whyAtRisk,
    donorDecisions,
    quantityCaps,
    procurementGuidance,
    generatedBy: 'deterministic',
    ...(fallbackReason ? { fallbackReason } : {}),
    cached: false,
  };
}
