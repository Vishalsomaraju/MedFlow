import { useState } from 'react';
import type { TransferStatus } from '@shared/contracts/domain';
import type { NetworkEvaluation, TransferAction } from '@shared/contracts/lifecycle';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { ExplanationPanel } from '@/components/shared/ExplanationPanel';
import { NetworkTopologySvg } from '@/components/shared/NetworkTopologySvg';
import { RiskBadge, TransferStatusBadge } from '@/components/shared/RiskBadge';
import { formatBridgeCategory, formatCurrency, formatDays, formatRejectionReason } from '@/lib/format/formatters';
import { TransferDetailPanel } from './TransferDetailPanel';

type DecisionKindFilter = 'all' | 'transfers' | 'procurement';
type StatusFilter = 'all' | TransferStatus;

interface DecisionsViewProps {
  readonly evaluation: NetworkEvaluation;
  readonly proposals: readonly TransferProposal[];
  readonly selectedProposalId: string | null;
  readonly onSelectProposalId: (proposalId: string | null) => void;
  readonly onTransferAction: (proposalId: string, action: TransferAction) => void;
}

export function DecisionsView({
  evaluation,
  proposals,
  selectedProposalId,
  onSelectProposalId,
  onTransferAction,
}: DecisionsViewProps) {
  const { scenario, redistribution, procurement } = evaluation;
  const [kindFilter, setKindFilter] = useState<DecisionKindFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const facMap = new Map(scenario.facilities.map((f) => [f.id, f]));
  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const diagnosticMap = new Map(
    redistribution.recipientDiagnostics.map((d) => [`${d.targetFacilityId}:${d.medicineId}`, d]),
  );

  const filteredProposals =
    statusFilter === 'all' ? proposals : proposals.filter((p) => p.status === statusFilter);
  const selectedProposal = proposals.find((p) => p.id === selectedProposalId) ?? null;
  const blockedShortages = redistribution.recipientDiagnostics.filter((d) => d.proposalIds.length === 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">
            Decisions — Simulated Redistribution &amp; Target-Stock Procurement
          </h2>
          <p className="text-xs text-slate-400">
            All actions are local simulations. Proposed transfers do not reduce procurement needs until approved or dispatched.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1.5">
            <label htmlFor="decision-kind-filter" className="text-xs text-slate-300">View</label>
            <select
              id="decision-kind-filter"
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as DecisionKindFilter)}
              className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
            >
              <option value="all">Transfers &amp; Procurement</option>
              <option value="transfers">Transfers only</option>
              <option value="procurement">Procurement only</option>
            </select>
          </div>
          {kindFilter !== 'procurement' && (
            <div className="flex items-center gap-1.5">
              <label htmlFor="transfer-status-filter" className="text-xs text-slate-300">Status</label>
              <select
                id="transfer-status-filter"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-100"
              >
                <option value="all">All statuses ({proposals.length})</option>
                <option value="proposed">Proposed</option>
                <option value="approved">Approved</option>
                <option value="dispatched">Dispatched</option>
                <option value="received">Received</option>
                <option value="rejected">Rejected</option>
                <option value="stale">Stale</option>
              </select>
            </div>
          )}
        </div>
      </div>

      {kindFilter !== 'procurement' && (
        <NetworkTopologySvg
          facilities={scenario.facilities}
          routes={scenario.routes}
          proposals={filteredProposals}
        />
      )}

      {kindFilter !== 'procurement' && (
        <section aria-labelledby="transfers-heading" className="space-y-3">
          <h3 id="transfers-heading" className="text-sm font-semibold text-white">
            Inter-Facility Transfer Proposals ({filteredProposals.length})
          </h3>

          {filteredProposals.length === 0 ? (
            <p className="rounded border border-slate-800 bg-slate-900/60 p-4 text-xs text-slate-300">
              No transfer proposals match the selected filter.
            </p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/70">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800 bg-slate-900 text-slate-400">
                    <th scope="col" className="px-3 py-2.5 font-medium">Route</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Medicine &amp; Batch</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Quantity</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Recipient Cover</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Details</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProposals.map((p) => {
                    const isOpen = selectedProposalId === p.id;
                    return (
                      <tr key={p.id} className="border-b border-slate-800/70">
                        <td className="px-3 py-2.5 font-medium text-slate-100">
                          {p.sourceFacilityId} → {p.targetFacilityId}
                        </td>
                        <td className="px-3 py-2.5 text-slate-200">
                          {p.medicineId} · <span className="font-mono text-slate-300">{p.batchId}</span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-100">
                          {p.transferUnits} {p.unit}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-slate-200">
                          {formatDays(p.recipientDaysOfCoverBefore)} → {formatDays(p.recipientDaysOfCoverAfter)}
                        </td>
                        <td className="px-3 py-2.5">
                          <TransferStatusBadge status={p.status} />
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-controls={isOpen ? 'transfer-detail-panel' : undefined}
                            onClick={() => onSelectProposalId(isOpen ? null : p.id)}
                            className="rounded border border-emerald-400/70 bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                          >
                            {isOpen ? 'Close' : 'Inspect & Act'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {selectedProposal && (
            <TransferDetailPanel
              proposal={selectedProposal}
              sourceFacility={facMap.get(selectedProposal.sourceFacilityId)}
              targetFacility={facMap.get(selectedProposal.targetFacilityId)}
              medicine={medMap.get(selectedProposal.medicineId)}
              rejections={
                diagnosticMap.get(`${selectedProposal.targetFacilityId}:${selectedProposal.medicineId}`)?.rejections ?? []
              }
              onAction={onTransferAction}
            />
          )}

          {blockedShortages.length > 0 && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-950/20 p-4 text-xs">
              <h4 className="font-semibold text-amber-200">
                Shortages Without Any Eligible Donor Transfer
              </h4>
              <ul className="mt-2 space-y-2 text-slate-200">
                {blockedShortages.map((diag) => (
                  <li key={`${diag.targetFacilityId}-${diag.medicineId}`}>
                    <span className="font-semibold text-white">
                      {diag.targetFacilityId} · {diag.medicineId}
                    </span>{' '}
                    (Gap {diag.recipientGapUnits} u — procurement required):{' '}
                    {diag.rejections
                      .map((r) => `${r.sourceFacilityId} [${r.reasonCode}: ${formatRejectionReason(r.reasonCode)}]`)
                      .join('; ')}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {kindFilter !== 'transfers' && (
        <section aria-labelledby="procurement-heading" className="space-y-3">
          {procurement.bridgeActions.length > 0 && (
            <div
              aria-labelledby="bridge-actions-heading"
              className="rounded-lg border border-rose-500/50 bg-rose-950/25 p-4 text-xs"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="bridge-actions-heading" className="text-sm font-semibold text-rose-200">
                  Urgent Bridge Shortage Actions ({procurement.bridgeActions.length})
                </h3>
                <span className="text-[11px] text-rose-200/80">
                  Pre-arrival coverage gaps even when long-term replenishment order quantity is 0
                </span>
              </div>
              <ul className="mt-3 space-y-2">
                {procurement.bridgeActions.map((action) => (
                  <li
                    key={action.id}
                    className="rounded border border-rose-500/30 bg-slate-950/75 p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-semibold text-white">
                        {formatBridgeCategory(action.category)}: {action.facilityId} · {action.medicineId} ({action.bridgeUnits}{' '}
                        {action.unit} bridge needed by {action.requiredByDate})
                      </p>
                      <span
                        className={
                          action.verificationStatus === 'verified'
                            ? 'rounded border border-emerald-500/40 bg-emerald-950/60 px-2 py-0.5 font-medium text-emerald-200'
                            : 'rounded border border-amber-500/50 bg-amber-950/60 px-2 py-0.5 font-medium text-amber-200'
                        }
                      >
                        {action.verificationStatus === 'verified'
                          ? 'Verified route'
                          : 'Requires human confirmation'}
                      </span>
                    </div>
                    <p className="mt-1 text-slate-300">
                      Current runway: {formatDays(action.preStockoutRunwayDays)} (stockout {action.stockoutDate}) · Std. lead time:{' '}
                      {action.standardLeadTimeDays} d
                      {action.existingReceiptId !== null && action.existingReceiptArrivalDate !== null
                        ? ` · Existing receipt ${action.existingReceiptId} (${action.existingReceiptUnits} ${action.unit}) due ${action.existingReceiptArrivalDate}`
                        : ''}
                    </p>
                    <p className="mt-1 text-slate-200">{action.suggestedResponse}</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>
                        Emergency / expedite cost: Unverified (standard contract unit ref:{' '}
                        {formatCurrency(action.referenceUnitCost, procurement.currency)}/{action.unit})
                      </span>
                      {action.matchingProposalId && (
                        <button
                          type="button"
                          onClick={() => onSelectProposalId(action.matchingProposalId)}
                          className="rounded border border-emerald-400/70 bg-emerald-700 px-2.5 py-1 font-semibold text-white hover:bg-emerald-800"
                        >
                          Inspect transfer {action.matchingProposalId}
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 id="procurement-heading" className="text-sm font-semibold text-white">
              Target-Stock Procurement Recommendations ({procurement.actionRequired.length} orders needed)
            </h3>
            <span className="text-xs text-slate-400">
              Method: Reorder Point + Target Coverage Horizon (non-EOQ) · Total Est.: {formatCurrency(procurement.totalEstimatedOrderCost, procurement.currency)}
            </span>
          </div>

          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/70">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 bg-slate-900 text-slate-400">
                  <th scope="col" className="px-3 py-2.5 font-medium">Facility</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Medicine</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Inv. Position</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">ROP / Target</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Order Qty</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Order By</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Est. Cost</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Urgency</th>
                </tr>
              </thead>
              <tbody>
                {procurement.recommendations.map((rec) => (
                  <tr key={`proc-${rec.facilityId}-${rec.medicineId}`} className="border-b border-slate-800/70">
                    <td className="px-3 py-2.5 font-medium text-slate-100">{rec.facilityId}</td>
                    <td className="px-3 py-2.5 text-slate-200">{rec.medicineId}</td>
                    <td className="px-3 py-2.5 font-mono text-slate-200">
                      {rec.inventoryPosition.inventoryPositionUnits} {rec.unit}
                      {rec.inventoryPosition.pendingProposalsExcludedUnits > 0 && (
                        <span className="block text-[11px] text-slate-400">
                          ({rec.inventoryPosition.pendingProposalsExcludedUnits} pending excl.)
                        </span>
                      )}
                      {rec.inventoryPosition.approvedOrDispatchedInboundUnits > 0 && (
                        <span className="block text-[11px] text-emerald-300">
                          (+{rec.inventoryPosition.approvedOrDispatchedInboundUnits} approved/in-transit)
                        </span>
                      )}
                      {rec.inventoryPosition.committedReceiptsAfterStockoutUnits > 0 && (
                        <span className="block text-[11px] text-sky-300">
                          (+{rec.inventoryPosition.committedReceiptsAfterStockoutUnits} post-stockout receipt in horizon)
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-300">
                      {rec.reorderPointUnits ?? 'N/A'} / {rec.targetStockUnits ?? 'N/A'}
                    </td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-white">
                      {rec.recommendedOrderUnits} {rec.unit}
                      {rec.bridgeShortage.required && (
                        <span className="block text-[11px] font-normal text-amber-300">
                          Bridge {rec.bridgeShortage.bridgeUnits} {rec.unit} before arrival
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-200">
                      {rec.orderByDays === null ? 'N/A' : `${rec.orderByDays} d`}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-200">
                      {formatCurrency(rec.estimatedOrderCost, rec.currency)}
                    </td>
                    <td className="px-3 py-2.5">
                      <RiskBadge level={rec.urgency} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ExplanationPanel evaluation={evaluation} proposals={proposals} />
    </div>
  );
}
