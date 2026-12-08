import type { NetworkEvaluation } from '@shared/contracts/lifecycle';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { RiskBadge, TransferStatusBadge } from '@/components/shared/RiskBadge';
import { RunwayChartSvg } from '@/components/shared/RunwayChartSvg';
import { formatBridgeCategory, formatCurrency, formatDays, formatDemand } from '@/lib/format/formatters';

interface OverviewViewProps {
  readonly evaluation: NetworkEvaluation;
  readonly proposals: readonly TransferProposal[];
  readonly onInspectProposal: (proposalId: string) => void;
  readonly onOpenDecisions: () => void;
}

export function OverviewView({
  evaluation,
  proposals,
  onInspectProposal,
  onOpenDecisions,
}: OverviewViewProps) {
  const { scenario, stockouts, expirySummaries, procurement } = evaluation;
  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const facMap = new Map(scenario.facilities.map((f) => [f.id, f]));

  const atRiskItems = stockouts.filter((s) => s.isAtRisk);
  const totalAtRiskUnits = expirySummaries.reduce((sum, e) => sum + e.totalAtRiskWastageUnits, 0);
  const totalAtRiskValue = expirySummaries.reduce((sum, e) => sum + e.totalEstimatedAtRiskValue, 0);
  const activeProposals = proposals.filter((p) => p.status !== 'rejected' && p.status !== 'stale' && p.status !== 'received');
  const priorityProposals = activeProposals.slice(0, 5);
  const urgentBridgeActions = procurement.bridgeActions.slice(0, 3);
  const immediateProcurements = procurement.actionRequired.slice(0, 3);

  return (
    <div className="space-y-6">
      <section aria-labelledby="overview-heading">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="overview-heading" className="text-base font-semibold text-white">
            Network Risk Summary — {scenario.name}
          </h2>
          <span className="text-xs text-slate-400">
            All metrics computed deterministically from batch inventory
          </span>
        </div>

        <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-3.5">
            <dt className="text-xs font-medium text-slate-400">At-Risk Stock Lines</dt>
            <dd className="mt-1 text-xl font-bold text-white">{atRiskItems.length}</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-3.5">
            <dt className="text-xs font-medium text-slate-400">Projected Expiry Wastage (Est.)</dt>
            <dd className="mt-1 text-xl font-bold text-white">
              {totalAtRiskUnits} u{' '}
              <span className="text-xs font-normal text-slate-400">
                ({formatCurrency(totalAtRiskValue, scenario.currency)})
              </span>
            </dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-3.5">
            <dt className="text-xs font-medium text-slate-400">Active Safe Transfers</dt>
            <dd className="mt-1 text-xl font-bold text-white">{activeProposals.length}</dd>
          </div>
          <div className="rounded-lg border border-slate-800 bg-slate-900 p-3.5">
            <dt className="text-xs font-medium text-slate-400">Procurement Orders Needed</dt>
            <dd className="mt-1 text-xl font-bold text-white">
              {procurement.actionRequired.length}{' '}
              <span className="text-xs font-normal text-slate-400">
                ({formatCurrency(procurement.totalEstimatedOrderCost, scenario.currency)})
              </span>
            </dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="what-at-risk-heading" className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
        <h3 id="what-at-risk-heading" className="text-sm font-semibold text-white">
          What Is at Risk &amp; Why
        </h3>
        {atRiskItems.length === 0 ? (
          <p className="mt-2 text-sm text-emerald-300">
            No facility-medicine lines are currently below replenishment lead time + warning buffer.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th scope="col" className="py-2 pr-3 font-medium">Facility</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Medicine</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Usable Stock</th>
                  <th scope="col" className="py-2 pr-3 font-medium">EMA Demand</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Runway / Lead Time</th>
                  <th scope="col" className="py-2 pr-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {atRiskItems.slice(0, 5).map((item) => {
                  const fac = facMap.get(item.facilityId);
                  const med = medMap.get(item.medicineId);
                  return (
                    <tr key={`${item.facilityId}-${item.medicineId}`} className="border-b border-slate-800/60">
                      <td className="py-2 pr-3 font-medium text-slate-100">{fac?.name ?? item.facilityId}</td>
                      <td className="py-2 pr-3 text-slate-200">{med?.name ?? item.medicineId}</td>
                      <td className="py-2 pr-3 font-mono text-slate-200">
                        {item.usableStockUnits} {med?.unit ?? 'units'}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-300">
                        {formatDemand(item.forecastDailyDemand, med?.unit ?? 'u')}
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-200">
                        {formatDays(item.effectiveDaysOfCover)} / {item.leadTimeDays} d
                      </td>
                      <td className="py-2 pr-3">
                        <RiskBadge level={item.riskLevel} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="priority-actions-heading" className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="priority-actions-heading" className="text-sm font-semibold text-white">
            Safest Next Actions (Top Priority Queue)
          </h3>
          <button
            type="button"
            onClick={onOpenDecisions}
            className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs font-semibold text-slate-100 hover:bg-slate-700"
          >
            Open all Decisions
          </button>
        </div>

        {priorityProposals.length === 0 && urgentBridgeActions.length === 0 && immediateProcurements.length === 0 ? (
          <p className="mt-2 text-sm text-slate-300">No urgent redistribution or procurement actions pending.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {urgentBridgeActions.map((bridge) => (
              <li
                key={bridge.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-rose-500/40 bg-rose-950/20 px-3 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold text-white">
                    {formatBridgeCategory(bridge.category)}: {bridge.bridgeUnits} {bridge.unit} of {bridge.medicineId} at{' '}
                    {bridge.facilityId} (needed by {bridge.requiredByDate})
                  </p>
                  <p className="text-slate-300">{bridge.suggestedResponse}</p>
                </div>
                <div className="flex items-center gap-2">
                  <RiskBadge level={bridge.urgency} />
                  <button
                    type="button"
                    onClick={() =>
                      bridge.matchingProposalId
                        ? onInspectProposal(bridge.matchingProposalId)
                        : onOpenDecisions()
                    }
                    className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-semibold text-slate-100 hover:bg-slate-700"
                  >
                    {bridge.matchingProposalId ? 'Inspect transfer' : 'Review bridge in Decisions'}
                  </button>
                </div>
              </li>
            ))}
            {priorityProposals.map((p) => (
              <li
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-100">
                    Transfer {p.transferUnits} {p.unit} of {p.medicineId}: {p.sourceFacilityId} → {p.targetFacilityId} (Batch {p.batchId})
                  </p>
                  <p className="text-slate-400">
                    Target runway {formatDays(p.recipientDaysOfCoverBefore)} → {formatDays(p.recipientDaysOfCoverAfter)} · Saves {p.wastagePreventedUnits} expiring units · Donor reserve preserved ({p.donorStockAfterUnits} ≥ {p.donorProtectedReserveUnits})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <TransferStatusBadge status={p.status} />
                  <button
                    type="button"
                    onClick={() => onInspectProposal(p.id)}
                    className="rounded border border-emerald-400/70 bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                  >
                    Inspect transfer
                  </button>
                </div>
              </li>
            ))}
            {immediateProcurements.map((rec) => (
              <li
                key={`proc-${rec.facilityId}-${rec.medicineId}`}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-slate-800 bg-slate-950/70 px-3 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold text-slate-100">
                    Target-Stock Procurement: Order {rec.recommendedOrderUnits} {rec.unit} of {rec.medicineId} for {rec.facilityId}
                  </p>
                  <p className="text-slate-400">
                    Inventory position {rec.inventoryPosition.inventoryPositionUnits} ≤ ROP {rec.reorderPointUnits} · Est. {formatCurrency(rec.estimatedOrderCost, rec.currency)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <RiskBadge level={rec.urgency} />
                  <button
                    type="button"
                    onClick={onOpenDecisions}
                    className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-semibold text-slate-100 hover:bg-slate-700"
                  >
                    Review in Decisions
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <RunwayChartSvg stockouts={stockouts} />
    </div>
  );
}
