import { useState } from 'react';
import type { SupportedCurrency } from '@shared/contracts/domain';
import type { BatchExpiryAssessment } from '@shared/contracts/expiry';
import type { NetworkEvaluation } from '@shared/contracts/lifecycle';
import { RiskBadge } from '@/components/shared/RiskBadge';
import type {
  SimulatedConsumptionInput,
  SimulatedDemandInput,
  SimulatedShipmentInput,
} from '@/lib/compute/inventorySimulation';
import {
  formatConfidence,
  formatCurrency,
  formatDays,
  formatDemand,
  formatExpiryAction,
} from '@/lib/format/formatters';
import { SimulationControls } from './SimulationControls';

interface FacilitiesViewProps {
  readonly evaluation: NetworkEvaluation;
  readonly onSimulateShipment?: (input: SimulatedShipmentInput) => void;
  readonly onAdvanceDate?: (days: number) => void;
  readonly onSimulateConsumption?: (input: SimulatedConsumptionInput) => void;
  readonly onAddDemandObservation?: (input: SimulatedDemandInput) => void;
}

export function FacilitiesView({
  evaluation,
  onSimulateShipment,
  onAdvanceDate,
  onSimulateConsumption,
  onAddDemandObservation,
}: FacilitiesViewProps) {
  const { scenario, stockouts, expirySummaries } = evaluation;
  const [selectedFacilityId, setSelectedFacilityId] = useState<string>('ALL');
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const medMap = new Map(scenario.medicines.map((m) => [m.id, m]));
  const facMap = new Map(scenario.facilities.map((f) => [f.id, f]));
  const expiryMap = new Map(expirySummaries.map((e) => [`${e.facilityId}:${e.medicineId}`, e]));
  const invMap = new Map(scenario.inventory.map((i) => [`${i.facilityId}:${i.medicineId}`, i]));

  const visibleStockouts =
    selectedFacilityId === 'ALL'
      ? stockouts
      : stockouts.filter((s) => s.facilityId === selectedFacilityId);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-white">Facilities Inventory &amp; FEFO Batches</h2>
          <p className="text-xs text-slate-400">
            Batch totals are the sole stock source of truth. Expand any row to inspect FEFO expiry consumption.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="facility-filter" className="text-xs font-medium text-slate-300">
            Filter Facility
          </label>
          <select
            id="facility-filter"
            value={selectedFacilityId}
            onChange={(e) => setSelectedFacilityId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-100"
          >
            <option value="ALL">All Facilities ({scenario.facilities.length})</option>
            {scenario.facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id} — {f.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {scenario.facilities.map((fac) => (
          <div key={fac.id} className="rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs">
            <p className="font-semibold text-white">{fac.name}</p>
            <p className="mt-0.5 text-slate-400">
              {fac.id} · {fac.region}
            </p>
            <p className="mt-1.5 font-medium text-slate-200">
              Storage: {fac.hasColdChain ? 'Cold-chain + Ambient' : 'Ambient only (no cold-chain)'}
            </p>
          </div>
        ))}
      </div>

      {onSimulateShipment && onAdvanceDate && onSimulateConsumption && onAddDemandObservation && (
        <SimulationControls
          referenceDate={scenario.referenceDate}
          facilities={scenario.facilities}
          medicines={scenario.medicines}
          onSimulateShipment={onSimulateShipment}
          onAdvanceDate={onAdvanceDate}
          onSimulateConsumption={onSimulateConsumption}
          onAddDemandObservation={onAddDemandObservation}
        />
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/70">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900 text-slate-400">
              <th scope="col" className="px-3 py-2.5 font-medium">Facility</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Medicine</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Usable Stock</th>
              <th scope="col" className="px-3 py-2.5 font-medium">EMA Demand</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Confidence</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Runway / Lead</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Expiry at Risk (Est.)</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Risk</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Batches</th>
            </tr>
          </thead>
          <tbody>
            {visibleStockouts.map((so) => {
              const key = `${so.facilityId}:${so.medicineId}`;
              const fac = facMap.get(so.facilityId);
              const med = medMap.get(so.medicineId);
              const expiry = expiryMap.get(key);
              const inv = invMap.get(key);
              const isExpanded = expandedKey === key;

              return (
                <FragmentRow
                  key={key}
                  rowKey={key}
                  facilityLabel={fac?.name ?? so.facilityId}
                  medicineLabel={med?.name ?? so.medicineId}
                  unit={med?.unit ?? 'units'}
                  usableStockUnits={so.usableStockUnits}
                  expiredStockUnits={so.expiredStockUnits}
                  unknownExpiryStockUnits={so.unknownExpiryStockUnits}
                  forecastDailyDemand={so.forecastDailyDemand}
                  confidence={formatConfidence(so.forecastConfidence)}
                  daysOfCover={so.effectiveDaysOfCover}
                  leadTimeDays={so.leadTimeDays}
                  riskLevel={so.riskLevel}
                  atRiskUnits={expiry?.totalAtRiskWastageUnits ?? 0}
                  atRiskValue={formatCurrency(expiry?.totalEstimatedAtRiskValue ?? 0, scenario.currency)}
                  isExpanded={isExpanded}
                  onToggle={() => setExpandedKey(isExpanded ? null : key)}
                  batches={expiry?.batches ?? []}
                  incomingReceipts={inv?.incomingReceipts ?? []}
                  currency={scenario.currency}
                />
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

interface FragmentRowProps {
  readonly rowKey: string;
  readonly facilityLabel: string;
  readonly medicineLabel: string;
  readonly unit: string;
  readonly usableStockUnits: number;
  readonly expiredStockUnits: number;
  readonly unknownExpiryStockUnits: number;
  readonly forecastDailyDemand: number | null;
  readonly confidence: string;
  readonly daysOfCover: number | null;
  readonly leadTimeDays: number;
  readonly riskLevel: Parameters<typeof RiskBadge>[0]['level'];
  readonly atRiskUnits: number;
  readonly atRiskValue: string;
  readonly isExpanded: boolean;
  readonly onToggle: () => void;
  readonly batches: readonly BatchExpiryAssessment[];
  readonly incomingReceipts: readonly { readonly id: string; readonly quantityUnits: number; readonly expectedArrivalDate: string; readonly status: string }[];
  readonly currency: SupportedCurrency;
}

function FragmentRow(props: FragmentRowProps) {
  const {
    rowKey,
    facilityLabel,
    medicineLabel,
    unit,
    usableStockUnits,
    expiredStockUnits,
    unknownExpiryStockUnits,
    forecastDailyDemand,
    confidence,
    daysOfCover,
    leadTimeDays,
    riskLevel,
    atRiskUnits,
    atRiskValue,
    isExpanded,
    onToggle,
    batches,
    incomingReceipts,
    currency,
  } = props;

  return (
    <>
      <tr className="border-b border-slate-800/70">
        <td className="px-3 py-2.5 font-medium text-slate-100">{facilityLabel}</td>
        <td className="px-3 py-2.5 text-slate-200">{medicineLabel}</td>
        <td className="px-3 py-2.5 font-mono text-slate-100">
          {usableStockUnits} {unit}
          {expiredStockUnits > 0 ? (
            <span className="ml-1 text-rose-300">({expiredStockUnits} expired excl.)</span>
          ) : null}
          {unknownExpiryStockUnits > 0 ? (
            <span className="ml-1 text-amber-300">({unknownExpiryStockUnits} unverified expiry excl.)</span>
          ) : null}
        </td>
        <td className="px-3 py-2.5 font-mono text-slate-300">{formatDemand(forecastDailyDemand, unit)}</td>
        <td className="px-3 py-2.5 text-slate-300">{confidence}</td>
        <td className="px-3 py-2.5 font-mono text-slate-200">
          {formatDays(daysOfCover)} / {leadTimeDays} d
        </td>
        <td className="px-3 py-2.5 font-mono text-slate-200">
          {atRiskUnits} {unit} <span className="text-slate-400">({atRiskValue})</span>
        </td>
        <td className="px-3 py-2.5">
          <RiskBadge level={riskLevel} />
        </td>
        <td className="px-3 py-2.5">
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-controls={`batches-${rowKey}`}
            onClick={onToggle}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-slate-100 hover:bg-slate-700"
          >
            {isExpanded ? 'Hide batches' : `Batches (${batches.length})`}
          </button>
        </td>
      </tr>
      {isExpanded && (
        <tr id={`batches-${rowKey}`} className="border-b border-slate-800 bg-slate-950/80">
          <td colSpan={9} className="px-4 py-3">
            <h4 className="mb-2 text-xs font-semibold text-slate-200">
              FEFO Batch Timeline — {facilityLabel} · {medicineLabel}
            </h4>
            {batches.length === 0 ? (
              <p className="text-xs text-slate-400">No batches currently held at this facility.</p>
            ) : (
              <table
                aria-label={`FEFO batch breakdown for ${facilityLabel} ${medicineLabel}`}
                className="w-full border-collapse text-left text-xs"
              >
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400">
                    <th scope="col" className="py-1.5 pr-3">Batch ID</th>
                    <th scope="col" className="py-1.5 pr-3">Qty</th>
                    <th scope="col" className="py-1.5 pr-3">Expiry Date</th>
                    <th scope="col" className="py-1.5 pr-3">Days Left</th>
                    <th scope="col" className="py-1.5 pr-3">Consumed</th>
                    <th scope="col" className="py-1.5 pr-3">At-Risk</th>
                    <th scope="col" className="py-1.5 pr-3">Est. Value</th>
                    <th scope="col" className="py-1.5 pr-3">FEFO Action</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.batchId} className="border-b border-slate-800/50">
                      <td className="py-1.5 pr-3 font-mono text-slate-100">{b.batchId}</td>
                      <td className="py-1.5 pr-3 font-mono text-slate-200">{b.batchQuantityUnits}</td>
                      <td className="py-1.5 pr-3 font-mono text-slate-300">{b.expiryDate ?? 'Unknown'}</td>
                      <td className="py-1.5 pr-3 font-mono text-slate-200">
                        {b.daysUntilExpiry === null
                          ? 'Unknown expiry'
                          : b.isExpired
                            ? `${b.daysUntilExpiry} d (Expired)`
                            : `${b.daysUntilExpiry} d`}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-slate-300">
                        {b.consumedUnits === null ? 'Unknown' : b.consumedUnits}
                      </td>
                      <td className="py-1.5 pr-3 font-mono text-amber-200">{b.atRiskWastageUnits}</td>
                      <td className="py-1.5 pr-3 font-mono text-slate-300">
                        {formatCurrency(b.isExpired ? b.estimatedExpiredValue : b.estimatedAtRiskValue, currency)}
                      </td>
                      <td className="py-1.5 pr-3 text-slate-200">{formatExpiryAction(b.recommendedAction)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {incomingReceipts.length > 0 && (
              <p className="mt-2 text-xs text-slate-400">
                Inbound receipts:{' '}
                {incomingReceipts.map((r) => `${r.id}: ${r.quantityUnits} (${r.status}, ${r.expectedArrivalDate})`).join('; ')}
              </p>
            )}
          </td>
        </tr>
      )}
    </>
  );
}
