import { useState } from 'react';
import type { Facility, Medicine } from '@shared/contracts/domain';
import type {
  SimulatedConsumptionInput,
  SimulatedDemandInput,
  SimulatedShipmentInput,
} from '@/lib/compute/inventorySimulation';

interface SimulationControlsProps {
  readonly referenceDate: string;
  readonly facilities: readonly Facility[];
  readonly medicines: readonly Medicine[];
  readonly onSimulateShipment: (input: SimulatedShipmentInput) => void;
  readonly onAdvanceDate: (days: number) => void;
  readonly onSimulateConsumption: (input: SimulatedConsumptionInput) => void;
  readonly onAddDemandObservation: (input: SimulatedDemandInput) => void;
}

export function SimulationControls({
  referenceDate,
  facilities,
  medicines,
  onSimulateShipment,
  onAdvanceDate,
  onSimulateConsumption,
  onAddDemandObservation,
}: SimulationControlsProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [facilityId, setFacilityId] = useState(facilities[0]?.id ?? 'FAC-A');
  const [medicineId, setMedicineId] = useState(medicines[0]?.id ?? 'MED-X');
  const [batchId, setBatchId] = useState('BCH-SIM-101');
  const [quantityUnits, setQuantityUnits] = useState('20');
  const [arrivalDate, setArrivalDate] = useState(referenceDate);
  const [expiryDate, setExpiryDate] = useState('2026-04-30');
  const [consumedUnits, setConsumedUnits] = useState('2');
  const [observedDemand, setObservedDemand] = useState('2.0');

  const safeFacilityId = facilities.some((f) => f.id === facilityId) ? facilityId : (facilities[0]?.id ?? '');
  const safeMedicineId = medicines.some((m) => m.id === medicineId) ? medicineId : (medicines[0]?.id ?? '');

  return (
    <section
      aria-labelledby="sim-controls-heading"
      className="rounded-lg border border-slate-800 bg-slate-900/70 p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 id="sim-controls-heading" className="text-sm font-semibold text-white">
            Simulated Inventory &amp; Demand Controls
          </h3>
          <p className="text-slate-400">
            All edits mutate simulated batches via FEFO/arrival validation only. Reference date: <span className="font-mono text-slate-200">{referenceDate}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onAdvanceDate(1)}
            className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 font-semibold text-slate-100 hover:bg-slate-700"
          >
            Simulate +1 Day ({referenceDate})
          </button>
          <button
            type="button"
            aria-expanded={isOpen}
            aria-controls="sim-controls-body"
            onClick={() => setIsOpen((prev) => !prev)}
            className="rounded border border-emerald-400/70 bg-emerald-700 px-3 py-1.5 font-semibold text-white hover:bg-emerald-800"
          >
            {isOpen ? 'Hide Simulation Editor' : 'Open Simulation Editor'}
          </button>
        </div>
      </div>

      {isOpen && (
        <div id="sim-controls-body" className="mt-4 space-y-4 border-t border-slate-800 pt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="sim-target-facility" className="mb-1 block font-medium text-slate-300">
                Simulated Facility
              </label>
              <select
                id="sim-target-facility"
                value={safeFacilityId}
                onChange={(e) => setFacilityId(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                {facilities.map((f) => (
                  <option key={f.id} value={f.id}>{f.id} — {f.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sim-target-medicine" className="mb-1 block font-medium text-slate-300">
                Simulated Medicine
              </label>
              <select
                id="sim-target-medicine"
                value={safeMedicineId}
                onChange={(e) => setMedicineId(e.target.value)}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-slate-100"
              >
                {medicines.map((m) => (
                  <option key={m.id} value={m.id}>{m.id} — {m.name} ({m.strength})</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSimulateShipment({
                  facilityId: safeFacilityId,
                  medicineId: safeMedicineId,
                  batchId,
                  quantityUnits: Number(quantityUnits),
                  arrivalDate,
                  expiryDate,
                });
              }}
              className="space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3"
            >
              <h4 className="font-semibold text-white">Receive Simulated Shipment</h4>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="sim-batch-id" className="mb-1 block text-slate-300">Batch ID</label>
                  <input
                    id="sim-batch-id"
                    type="text"
                    value={batchId}
                    onChange={(e) => setBatchId(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="sim-batch-qty" className="mb-1 block text-slate-300">Qty (units)</label>
                  <input
                    id="sim-batch-qty"
                    type="number"
                    min={1}
                    max={1000000}
                    value={quantityUnits}
                    onChange={(e) => setQuantityUnits(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="sim-arrival-date" className="mb-1 block text-slate-300">Arrival Date</label>
                  <input
                    id="sim-arrival-date"
                    type="date"
                    value={arrivalDate}
                    onChange={(e) => setArrivalDate(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="sim-expiry-date" className="mb-1 block text-slate-300">Expiry Date</label>
                  <input
                    id="sim-expiry-date"
                    type="date"
                    value={expiryDate}
                    onChange={(e) => setExpiryDate(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full rounded border border-emerald-400/70 bg-emerald-700 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-800"
              >
                Simulate Shipment Receipt
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onSimulateConsumption({
                  facilityId: safeFacilityId,
                  medicineId: safeMedicineId,
                  consumedUnits: Number(consumedUnits),
                });
              }}
              className="flex flex-col justify-between space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3"
            >
              <div className="space-y-2">
                <h4 className="font-semibold text-white">Simulate Consumption (FEFO)</h4>
                <div>
                  <label htmlFor="sim-consume-qty" className="mb-1 block text-slate-300">Consumed Units</label>
                  <input
                    id="sim-consume-qty"
                    type="number"
                    min={1}
                    max={100000}
                    value={consumedUnits}
                    onChange={(e) => setConsumedUnits(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                  />
                </div>
                <p className="text-slate-400">Deducts from unexpired batches in FEFO order and appends to history.</p>
              </div>
              <button
                type="submit"
                className="w-full rounded border border-sky-500 bg-sky-700 px-2.5 py-1.5 font-semibold text-white hover:bg-sky-800"
              >
                Simulate FEFO Consumption
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                onAddDemandObservation({
                  facilityId: safeFacilityId,
                  medicineId: safeMedicineId,
                  observedDailyDemand: Number(observedDemand),
                });
              }}
              className="flex flex-col justify-between space-y-2 rounded border border-slate-800 bg-slate-950/70 p-3"
            >
              <div className="space-y-2">
                <h4 className="font-semibold text-white">Append Demand Observation</h4>
                <div>
                  <label htmlFor="sim-demand-obs" className="mb-1 block text-slate-300">Observed Demand (units/day)</label>
                  <input
                    id="sim-demand-obs"
                    type="number"
                    min={0}
                    max={100000}
                    step="0.25"
                    value={observedDemand}
                    onChange={(e) => setObservedDemand(e.target.value)}
                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-slate-100"
                  />
                </div>
                <p className="text-slate-400">Appends a new EMA observation without overwriting prior history.</p>
              </div>
              <button
                type="submit"
                className="w-full rounded border border-slate-600 bg-slate-800 px-2.5 py-1.5 font-semibold text-white hover:bg-slate-700"
              >
                Append Demand Observation
              </button>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
