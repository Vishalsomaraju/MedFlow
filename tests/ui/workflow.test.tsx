import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '@/app/App';
import { BENCHMARK_SCENARIO } from '@/lib/constants/benchmarkScenario';
import { isSupplyExplanation } from '@/services/apiService';

describe('End-to-end standalone UI workflow', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('walks through benchmark risk detection, transfer approval/dispatch/receipt, recalculation, and confirmed reset without AI', () => {
    render(<App />);

    // Overview immediately shows FAC-A MED-X 4.0 d Critical shortage
    expect(screen.getByRole('heading', { name: /Network Risk Summary/i })).toHaveTextContent(
      /Canonical 3-Facility Benchmark/i,
    );
    expect(screen.getByText(/4\.0 d \/ 6 d/i)).toBeInTheDocument();

    // Inspect Facilities & expand FEFO batch timeline
    fireEvent.click(screen.getByRole('button', { name: /^Facilities$/i }));
    expect(screen.getByRole('heading', { name: /Facilities Inventory/i })).toBeInTheDocument();
    const batchButtons = screen.getAllByRole('button', { name: /Batches \(2\)/i });
    fireEvent.click(batchButtons[0]!);
    expect(screen.getByText(/FEFO Batch Timeline/i)).toBeInTheDocument();
    expect(screen.getByText('BCH-B-X01')).toBeInTheDocument();

    // Inspect Medicines exact identity
    fireEvent.click(screen.getByRole('button', { name: /^Medicines$/i }));
    expect(screen.getByText(/1 g · IV Vial/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Refrigerated \(2–8°C\)/i).length).toBeGreaterThan(0);

    // Go back to Overview and open the primary FAC-B -> FAC-A MED-X transfer in Decisions
    fireEvent.click(screen.getByRole('button', { name: /^Overview$/i }));
    const inspectButtons = screen.getAllByRole('button', { name: /Inspect transfer/i });
    fireEvent.click(inspectButtons[0]!);

    const detailPanel = screen.getByRole('region', { name: /Transfer detail/i });
    expect(detailPanel).toHaveTextContent(/BCH-B-X01/i);
    expect(detailPanel).toHaveTextContent(/15 vials/i);
    expect(detailPanel).toHaveTextContent(/INSUFFICIENT_SURPLUS/i);

    // Before approval: FAC-A MED-X procurement shows 29 vials needed
    const procTableBefore = screen.getByRole('heading', { name: /Target-Stock Procurement Recommendations/i })
      .closest('section')!;
    expect(procTableBefore).toHaveTextContent(/29 vials/i);

    // Simulate Approve -> procurement immediately recalculates FAC-A MED-X order to 0
    fireEvent.click(within(detailPanel).getByRole('button', { name: /Simulate Approve/i }));
    expect(screen.getByRole('status', { name: /Action feedback/i })).toHaveTextContent(/moved to approved/i);

    // Simulate Dispatch -> Receive & Move Batch
    fireEvent.click(screen.getByRole('button', { name: /Simulate Dispatch/i }));
    fireEvent.click(screen.getByRole('button', { name: /Simulate Receive & Move Batch/i }));
    expect(screen.getByRole('status', { name: /Action feedback/i })).toHaveTextContent(/moved to received/i);
    expect(screen.getByText(/Sim v2/i)).toBeInTheDocument();

    // Verify Facilities recalculated FAC-A MED-X to 20 vials / 16.0 d
    fireEvent.click(screen.getByRole('button', { name: /^Facilities$/i }));
    const facARow = screen.getByText(/16\.0 d \/ 6 d/i).closest('tr')!;
    expect(facARow).toHaveTextContent(/20 vials/i);

    // Confirmed destructive reset: Cancel keeps Sim v2, Confirm reset restores Sim v1 and 4.0 d runway
    fireEvent.click(screen.getByRole('button', { name: /Reset simulation/i }));
    fireEvent.click(screen.getByRole('button', { name: /Cancel/i }));
    expect(screen.getByText(/Sim v2/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Reset simulation/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm reset/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Overview$/i }));
    expect(screen.getByText(/Sim v1/i)).toBeInTheDocument();
    expect(screen.getByText(/4\.0 d \/ 6 d/i)).toBeInTheDocument();
  });

  it('allows interactive simulated shipment receipt, FEFO consumption, and demand observation inside Facilities', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /^Facilities$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Open Simulation Editor/i }));

    // Add immediate simulated shipment (20 vials on 5 vials -> 25 vials total) to FAC-A MED-X
    fireEvent.click(screen.getByRole('button', { name: /Simulate Shipment Receipt/i }));
    expect(screen.getByRole('status', { name: /Action feedback/i })).toHaveTextContent(/added batch BCH-SIM-101/i);
    const facARowAfterReceipt = screen.getByText(/^25 vials$/i).closest('tr')!;
    expect(facARowAfterReceipt).toHaveTextContent(/20\.0 d \/ 6 d/i);

    // Simulate FEFO consumption of 2 units
    fireEvent.click(screen.getByRole('button', { name: /Simulate FEFO Consumption/i }));
    expect(screen.getByRole('status', { name: /Action feedback/i })).toHaveTextContent(/Simulated FEFO consumption of 2 units/i);

    // Append demand observation
    fireEvent.click(screen.getByRole('button', { name: /Append Demand Observation/i }));
    expect(screen.getByRole('status', { name: /Action feedback/i })).toHaveTextContent(/Appended simulated demand observation/i);
  });

  it('switches to Regional scenario and surfaces cold-chain and arrival rejection diagnostics', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Scenario/i), { target: { value: 'regional' } });
    fireEvent.click(screen.getByRole('button', { name: /^Decisions/i }));

    const blockedBox = screen.getByText(/Shortages Without Any Eligible Donor Transfer/i).closest('div')!;
    expect(within(blockedBox).getByText(/TARGET_STORAGE_UNAVAILABLE/i)).toBeInTheDocument();
    expect(within(blockedBox).getByText(/ARRIVAL_AFTER_STOCKOUT/i)).toBeInTheDocument();

    const inspectButtons = screen.getAllByRole('button', { name: /Inspect & Act/i });
    fireEvent.click(inspectButtons[1]!);
    const detailPanel = screen.getByRole('region', { name: /Transfer detail/i });
    expect(detailPanel).toHaveTextContent(/COLD_CHAIN_UNSUPPORTED/i);
    expect(detailPanel).toHaveTextContent(/BATCH_EXPIRES_BEFORE_ARRIVAL/i);
  });

  it('recovers safely on corrupt localStorage and shows a non-blocking warning when persistence fails', () => {
    window.localStorage.setItem('medflow:simulation:v2:benchmark', 'not-valid-json');
    render(<App />);

    expect(screen.getByRole('alert')).toHaveTextContent(/Corrupt saved simulation JSON/i);
    fireEvent.click(screen.getByRole('button', { name: /Dismiss/i }));

    // Force storage write failure and apply a simulated transfer approval in memory
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const inspectButtons = screen.getAllByRole('button', { name: /Inspect transfer/i });
    fireEvent.click(inspectButtons[0]!);
    const detailPanel = screen.getByRole('region', { name: /Transfer detail/i });
    fireEvent.click(within(detailPanel).getByRole('button', { name: /Simulate Approve/i }));

    expect(screen.getByRole('alert', { name: /Persistence warning/i })).toHaveTextContent(/may be lost on refresh/i);
    expect(screen.getByRole('status', { name: /Action feedback/i })).toHaveTextContent(/applied in memory/i);
  });

  it('renders deterministic explanation immediately, rejects malformed 200 API JSON, and falls back when API is unavailable', async () => {
    expect(
      isSupplyExplanation({
        summary: 'FAC-A needs MED-X.',
        whyAtRisk: ['FAC-A low stock.'],
        donorDecisions: ['FAC-B safe.'],
        quantityCaps: ['Capped at 15.'],
        procurementGuidance: ['Order 29 vials.'],
        generatedBy: 'gemini',
        cached: false,
        unexpectedKey: 'rejected',
      }),
    ).toBe(false);

    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ summary: 'bad', unexpected: true }), { status: 200 });
    try {
      render(<App />);
      fireEvent.click(screen.getByRole('button', { name: /^Decisions/i }));

      expect(screen.getByRole('heading', { name: /Decision Explanation Brief/i })).toBeInTheDocument();
      expect(screen.getByText(/Deterministic rules engine/i)).toBeInTheDocument();
      expect(screen.getByText(/FAC-A holds 5 vials of MED-X/i)).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: /Optional AI Wording/i }));
      const notice = await screen.findByRole('status', { name: /Explanation source notice/i });
      expect(notice).toHaveTextContent(/Optional server API unavailable/i);
      expect(screen.getByText(/FAC-A holds 5 vials of MED-X/i)).toBeInTheDocument();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('surfaces urgent bridge shortage action in Overview and Decisions even when regular recommended order quantity is zero', () => {
    const day5BridgeScenario = {
      ...BENCHMARK_SCENARIO,
      inventory: BENCHMARK_SCENARIO.inventory.map((rec) => {
        if (rec.facilityId === 'FAC-A' && rec.medicineId === 'MED-X') {
          return {
            ...rec,
            incomingReceipts: [
              {
                id: 'R-DAY5-UI',
                medicineId: 'MED-X',
                quantityUnits: 30,
                expectedArrivalDate: '2026-01-20',
                status: 'committed' as const,
              },
            ],
          };
        }
        if (rec.facilityId === 'FAC-B' && rec.medicineId === 'MED-X') {
          return {
            ...rec,
            batches: [{ id: 'BCH-B-X02', medicineId: 'MED-X', quantityUnits: 20, expiryDate: '2026-04-20' }],
          };
        }
        return rec;
      }),
    };
    window.localStorage.setItem(
      'medflow:simulation:v2:benchmark',
      JSON.stringify({
        schemaVersion: 2,
        scenarioId: 'benchmark',
        scenario: day5BridgeScenario,
        proposalOverrides: [],
      }),
    );

    render(<App />);
    // Overview shows the bridge action in Safest Next Actions
    expect(screen.getByText(/Expedite Existing Receipt: 2 vials of MED-X at FAC-A/i)).toBeInTheDocument();

    // Navigate to Decisions -> Urgent Bridge Shortage Actions section renders with deadline and confirmation status
    fireEvent.click(screen.getByRole('button', { name: /^Decisions/i }));
    const bridgeRegion = screen.getByText(/Urgent Bridge Shortage Actions/i).closest('div')!.parentElement!;
    expect(within(bridgeRegion).getAllByText(/R-DAY5-UI/).length).toBeGreaterThan(0);
    expect(within(bridgeRegion).getAllByText(/Requires human confirmation/i).length).toBeGreaterThan(0);
    expect(within(bridgeRegion).getAllByText(/Emergency \/ expedite cost: Unverified/i).length).toBeGreaterThan(0);
  });
});
