import type { NetworkEvaluation } from '@shared/contracts/lifecycle';
import { RiskBadge } from '@/components/shared/RiskBadge';
import {
  formatCurrency,
  formatDays,
  formatDemand,
  formatStorageRequirement,
} from '@/lib/format/formatters';

interface MedicinesViewProps {
  readonly evaluation: NetworkEvaluation;
}

export function MedicinesView({ evaluation }: MedicinesViewProps) {
  const { scenario, stockouts, expirySummaries } = evaluation;
  const expiryMap = new Map(expirySummaries.map((e) => [`${e.facilityId}:${e.medicineId}`, e]));
  const facMap = new Map(scenario.facilities.map((f) => [f.id, f]));

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-base font-semibold text-white">
          Medicines Catalogue &amp; Network Distribution
        </h2>
        <p className="text-xs text-slate-400">
          Exact product identities (strength, dosage form, storage tier). No clinical substitution is modelled.
        </p>
      </div>

      <section aria-labelledby="medicine-catalogue-heading" className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-900/70">
        <h3 id="medicine-catalogue-heading" className="sr-only">
          Simulated Medicine Identities
        </h3>
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900 text-slate-400">
              <th scope="col" className="px-3 py-2.5 font-medium">ID</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Medicine Name</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Strength &amp; Form</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Storage Requirement</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Lead Time</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Unit Cost</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Network Usable</th>
              <th scope="col" className="px-3 py-2.5 font-medium">Expiry at Risk (Est.)</th>
            </tr>
          </thead>
          <tbody>
            {scenario.medicines.map((med) => {
              const medStockouts = stockouts.filter((s) => s.medicineId === med.id);
              const networkUsable = medStockouts.reduce((sum, s) => sum + s.usableStockUnits, 0);
              const networkAtRisk = medStockouts.reduce(
                (sum, s) => sum + (expiryMap.get(`${s.facilityId}:${s.medicineId}`)?.totalAtRiskWastageUnits ?? 0),
                0,
              );
              const networkAtRiskValue = medStockouts.reduce(
                (sum, s) => sum + (expiryMap.get(`${s.facilityId}:${s.medicineId}`)?.totalEstimatedAtRiskValue ?? 0),
                0,
              );

              return (
                <tr key={med.id} className="border-b border-slate-800/70">
                  <td className="px-3 py-2.5 font-mono font-semibold text-white">{med.id}</td>
                  <td className="px-3 py-2.5 font-medium text-slate-100">{med.name}</td>
                  <td className="px-3 py-2.5 text-slate-300">
                    {med.strength} · {med.dosageForm}
                  </td>
                  <td className="px-3 py-2.5 text-slate-200">
                    {formatStorageRequirement(med.storageRequirement)}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-200">{med.leadTimeDays} d</td>
                  <td className="px-3 py-2.5 font-mono text-slate-200">
                    {formatCurrency(med.unitCost, scenario.currency)} / {med.unit}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-slate-100">
                    {networkUsable} {med.unit}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-amber-200">
                    {networkAtRisk} {med.unit}{' '}
                    <span className="text-slate-400">({formatCurrency(networkAtRiskValue, scenario.currency)})</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="medicine-distribution-heading" className="space-y-3">
        <h3 id="medicine-distribution-heading" className="text-sm font-semibold text-white">
          Facility-by-Facility Distribution
        </h3>
        <div className="grid gap-4 lg:grid-cols-3">
          {scenario.medicines.map((med) => {
            const rows = stockouts
              .filter((s) => s.medicineId === med.id)
              .sort((a, b) => a.facilityId.localeCompare(b.facilityId));
            return (
              <div key={med.id} className="rounded-lg border border-slate-800 bg-slate-900/70 p-3.5">
                <div className="mb-2 flex items-baseline justify-between gap-2">
                  <h4 className="text-xs font-semibold text-white">
                    {med.id} · {med.name}
                  </h4>
                  <span className="text-xs text-slate-400">{formatStorageRequirement(med.storageRequirement)}</span>
                </div>
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-800 text-slate-400">
                      <th scope="col" className="py-1.5 pr-2">Facility</th>
                      <th scope="col" className="py-1.5 pr-2">Stock</th>
                      <th scope="col" className="py-1.5 pr-2">Demand</th>
                      <th scope="col" className="py-1.5 pr-2">Runway</th>
                      <th scope="col" className="py-1.5">Risk</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((so) => (
                      <tr key={`${so.facilityId}-${so.medicineId}`} className="border-b border-slate-800/50">
                        <td className="py-1.5 pr-2 font-medium text-slate-200" title={facMap.get(so.facilityId)?.name}>
                          {so.facilityId}
                        </td>
                        <td className="py-1.5 pr-2 font-mono text-slate-100">{so.usableStockUnits}</td>
                        <td className="py-1.5 pr-2 font-mono text-slate-300">
                          {formatDemand(so.forecastDailyDemand, med.unit)}
                        </td>
                        <td className="py-1.5 pr-2 font-mono text-slate-200">{formatDays(so.effectiveDaysOfCover)}</td>
                        <td className="py-1.5">
                          <RiskBadge level={so.riskLevel} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
