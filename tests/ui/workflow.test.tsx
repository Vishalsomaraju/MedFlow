import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '@/app/App';

describe('End-to-end standalone UI workflow', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('walks through benchmark risk detection, transfer approval/dispatch/receipt, recalculation, and reset without AI', () => {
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

    // Reset simulation restores Sim v1 and 4.0 d runway
    fireEvent.click(screen.getByRole('button', { name: /Reset simulation/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Overview$/i }));
    expect(screen.getByText(/Sim v1/i)).toBeInTheDocument();
    expect(screen.getByText(/4\.0 d \/ 6 d/i)).toBeInTheDocument();
  });

  it('switches to Regional scenario and surfaces cold-chain and arrival rejection diagnostics', () => {
    render(<App />);
    fireEvent.change(screen.getByLabelText(/Scenario/i), { target: { value: 'regional' } });
    fireEvent.click(screen.getByRole('button', { name: /^Decisions/i }));

    const blockedBox = screen.getByText(/Shortages Without Any Eligible Donor Transfer/i).closest('div')!;
    expect(within(blockedBox).getByText(/TARGET_STORAGE_UNAVAILABLE/i)).toBeInTheDocument();
    expect(within(blockedBox).getByText(/ARRIVAL_AFTER_STOCKOUT/i)).toBeInTheDocument();

    // Inspect FAC-A -> FAC-B MED-INS transfer to verify rejected donor FAC-C & skipped batch BCH-M-INS-0
    const inspectButtons = screen.getAllByRole('button', { name: /Inspect & Act/i });
    fireEvent.click(inspectButtons[1]!);
    const detailPanel = screen.getByRole('region', { name: /Transfer detail/i });
    expect(detailPanel).toHaveTextContent(/COLD_CHAIN_UNSUPPORTED/i);
    expect(detailPanel).toHaveTextContent(/BATCH_EXPIRES_BEFORE_ARRIVAL/i);
  });

  it('recovers safely and displays an alert when localStorage contains corrupt state', () => {
    window.localStorage.setItem('medflow:simulation:v1:benchmark', 'not-valid-json');
    render(<App />);

    expect(screen.getByRole('alert')).toHaveTextContent(/Corrupt saved simulation JSON/i);
    expect(screen.getByText(/Canonical 3-Facility Benchmark/i)).toBeInTheDocument();
  });

  it('renders deterministic explanation immediately in Decisions and preserves it if optional API is unavailable', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      throw new Error('Network offline');
    };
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
});
