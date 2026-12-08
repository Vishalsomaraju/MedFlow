import type { Facility, Medicine } from '@shared/contracts/domain';
import type { TransferAction } from '@shared/contracts/lifecycle';
import type {
  CandidateRejection,
  TransferProposal,
} from '@shared/contracts/redistribution';
import { TransferStatusBadge } from '@/components/shared/RiskBadge';
import {
  formatCapReason,
  formatCurrency,
  formatDays,
  formatRejectionReason,
  formatStorageRequirement,
} from '@/lib/format/formatters';

interface TransferDetailPanelProps {
  readonly proposal: TransferProposal;
  readonly sourceFacility: Facility | undefined;
  readonly targetFacility: Facility | undefined;
  readonly medicine: Medicine | undefined;
  readonly rejections: readonly CandidateRejection[];
  readonly onAction: (proposalId: string, action: TransferAction) => void;
}

export function TransferDetailPanel({
  proposal,
  sourceFacility,
  targetFacility,
  medicine,
  rejections,
  onAction,
}: TransferDetailPanelProps) {
  const canApprove = proposal.status === 'proposed';
  const canDispatch = proposal.status === 'approved';
  const canReceive = proposal.status === 'approved' || proposal.status === 'dispatched';
  const canReject = proposal.status === 'proposed' || proposal.status === 'approved';

  return (
    <section
      id="transfer-detail-panel"
      aria-label={`Transfer detail ${proposal.id}`}
      className="rounded-lg border border-slate-700 bg-slate-950 p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h4 className="text-sm font-semibold text-white">
            {proposal.sourceFacilityId} → {proposal.targetFacilityId} · {proposal.transferUnits} {proposal.unit} ({proposal.medicineId})
          </h4>
          <p className="mt-0.5 font-mono text-slate-400">
            Proposal ID: {proposal.id} · Scenario v{proposal.scenarioVersion}
          </p>
        </div>
        <TransferStatusBadge status={proposal.status} />
      </div>

      {proposal.status === 'stale' && proposal.invalidationReason && (
        <div
          role="note"
          className="mt-3 rounded border border-amber-500/50 bg-amber-950/60 px-3 py-2 text-amber-100"
        >
          <span className="font-semibold">Marked stale after scenario change:</span> {proposal.invalidationReason}
        </div>
      )}

      <dl className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Source &amp; Destination</dt>
          <dd className="mt-1 text-slate-100">
            {sourceFacility?.name ?? proposal.sourceFacilityId} → {targetFacility?.name ?? proposal.targetFacilityId}
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Exact Medicine &amp; Source Batch</dt>
          <dd className="mt-1 text-slate-100">
            {medicine ? `${medicine.name} (${medicine.strength}, ${medicine.dosageForm})` : proposal.medicineId}
            <div className="font-mono text-slate-300">
              Batch {proposal.batchId} · Exp {proposal.batchExpiryDate} ({proposal.batchDaysUntilExpiry}d)
            </div>
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Quantity &amp; Cap Reason</dt>
          <dd className="mt-1 text-slate-100">
            <span className="font-mono font-semibold">{proposal.transferUnits} {proposal.unit}</span>
            <div className="text-slate-300">Capped by: {formatCapReason(proposal.cappedBy)}</div>
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Donor Stock &amp; Protected Reserve</dt>
          <dd className="mt-1 font-mono text-slate-100">
            {proposal.donorStockBeforeUnits} → {proposal.donorStockAfterUnits} {proposal.unit} (Reserve ≥ {proposal.donorProtectedReserveUnits})
            <div className="text-slate-300">
              Cover: {formatDays(proposal.donorDaysOfCoverBefore)} → {formatDays(proposal.donorDaysOfCoverAfter)}
            </div>
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Recipient Stock &amp; Runway</dt>
          <dd className="mt-1 font-mono text-slate-100">
            {proposal.recipientStockBeforeUnits} → {proposal.recipientStockAfterUnits} {proposal.unit}
            <div className="text-slate-300">
              Cover: {formatDays(proposal.recipientDaysOfCoverBefore)} → {formatDays(proposal.recipientDaysOfCoverAfter)}
            </div>
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Expected Arrival &amp; Shelf Life</dt>
          <dd className="mt-1 font-mono text-slate-100">
            Ready {proposal.expectedReadyDate} ({proposal.effectiveDeliveryDays}d incl. {proposal.handlingBufferHours}h handling)
            <div className="text-slate-300">
              Margin before stockout: {proposal.arrivalMarginBeforeStockoutDays}d · Post-handling shelf life: {proposal.expiryRemainingDaysAfterHandling}d
            </div>
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Route, Capacity &amp; Cost</dt>
          <dd className="mt-1 font-mono text-slate-100">
            {proposal.transitHours}h transit · Cap {proposal.routeRemainingCapacityBefore} → {proposal.routeRemainingCapacityAfter} / {proposal.routeMaxCapacityUnits}
            <div className="text-slate-300">
              Transfer cost: {formatCurrency(proposal.transferCost, proposal.currency)} · Wastage saved: {proposal.wastagePreventedUnits} {proposal.unit}
            </div>
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Cold-Chain Compatibility</dt>
          <dd className="mt-1 text-slate-100">
            {medicine ? formatStorageRequirement(medicine.storageRequirement) : 'Standard'} ·{' '}
            <span className="text-emerald-300">
              {proposal.coldChainCompatible ? 'Route & target verified compatible' : 'Incompatible'}
            </span>
          </dd>
        </div>
        <div className="rounded border border-slate-800 bg-slate-900/60 p-2.5">
          <dt className="font-medium text-slate-400">Eligibility &amp; Score</dt>
          <dd className="mt-1 text-slate-100">
            Feasibility {proposal.feasibilityScore}/100
            <div className="text-slate-300">{proposal.eligibilityReasonCodes.join(', ')}</div>
          </dd>
        </div>
      </dl>

      <div className="mt-3 rounded border border-slate-800 bg-slate-900/40 p-2.5">
        <p className="font-medium text-slate-300">Rejected Alternatives for {proposal.targetFacilityId} ({proposal.medicineId})</p>
        {rejections.length === 0 ? (
          <p className="mt-1 text-slate-400">No rejected candidate donors or batches for this need.</p>
        ) : (
          <ul className="mt-1 space-y-1 text-slate-300">
            {rejections.map((rej, idx) => (
              <li key={`${rej.sourceFacilityId}-${rej.batchId ?? 'route'}-${rej.reasonCode}-${idx}`}>
                <span className="font-mono text-rose-300">{rej.reasonCode}</span> — Donor {rej.sourceFacilityId}
                {rej.batchId ? ` (Batch ${rej.batchId})` : ''}: {formatRejectionReason(rej.reasonCode)}
              </li>
            ))}
          </ul>
        )}
      </div>

      {(canApprove || canDispatch || canReceive || canReject) && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800 pt-3">
          <span className="mr-1 font-medium text-amber-200">Simulated actions:</span>
          {canApprove && (
            <button
              type="button"
              onClick={() => onAction(proposal.id, 'approve')}
              className="rounded border border-emerald-400/70 bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
            >
              Simulate Approve
            </button>
          )}
          {canDispatch && (
            <button
              type="button"
              onClick={() => onAction(proposal.id, 'dispatch')}
              className="rounded border border-sky-500 bg-sky-700 px-3 py-1.5 font-semibold text-white hover:bg-sky-600"
            >
              Simulate Dispatch
            </button>
          )}
          {canReceive && (
            <button
              type="button"
              onClick={() => onAction(proposal.id, 'receive')}
              className="rounded border border-emerald-400 bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-600"
            >
              Simulate Receive &amp; Move Batch
            </button>
          )}
          {canReject && (
            <button
              type="button"
              onClick={() => onAction(proposal.id, 'reject')}
              className="rounded border border-slate-600 bg-slate-800 px-3 py-1.5 font-semibold text-slate-200 hover:bg-slate-700"
            >
              Simulate Reject
            </button>
          )}
        </div>
      )}
    </section>
  );
}
