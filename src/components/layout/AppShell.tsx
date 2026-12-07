import { type ReactNode, useState } from 'react';
import type { ActionFeedback } from '@/hooks/useScenarioSimulation';
import type { ScenarioId } from '@/services/storageService';

export type DestinationId = 'overview' | 'facilities' | 'medicines' | 'decisions';

const DESTINATIONS: readonly { readonly id: DestinationId; readonly label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'facilities', label: 'Facilities' },
  { id: 'medicines', label: 'Medicines' },
  { id: 'decisions', label: 'Decisions' },
];

interface AppShellProps {
  readonly activeDestination: DestinationId;
  readonly onSelectDestination: (dest: DestinationId) => void;
  readonly scenarioId: ScenarioId;
  readonly referenceDate: string;
  readonly scenarioVersion: number;
  readonly onSwitchScenario: (nextId: ScenarioId) => void;
  readonly onResetScenario: () => void;
  readonly recoveryNotice: string | null;
  readonly onDismissRecoveryNotice: () => void;
  readonly storageWarning: string | null;
  readonly onDismissStorageWarning: () => void;
  readonly feedback: ActionFeedback | null;
  readonly onDismissFeedback: () => void;
  readonly urgentCount: number;
  readonly children: ReactNode;
}

export function AppShell(props: AppShellProps) {
  const {
    activeDestination,
    onSelectDestination,
    scenarioId,
    referenceDate,
    scenarioVersion,
    onSwitchScenario,
    onResetScenario,
    recoveryNotice,
    onDismissRecoveryNotice,
    storageWarning,
    onDismissStorageWarning,
    feedback,
    onDismissFeedback,
    urgentCount,
    children,
  } = props;

  const [confirmingReset, setConfirmingReset] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <h1 className="text-lg font-bold tracking-tight text-white">MedFlow</h1>
              <p className="text-xs text-slate-300">
                Predictive Medicine Supply Intelligence
              </p>
            </div>
            <span
              role="status"
              aria-label="Simulation notice"
              className="rounded border border-amber-500/50 bg-amber-950/60 px-2.5 py-0.5 text-xs font-semibold text-amber-200"
            >
              Simulated Supply-Chain Demo — No Live Hospital Data
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="scenario-select" className="text-xs font-medium text-slate-300">
              Scenario
            </label>
            <select
              id="scenario-select"
              value={scenarioId}
              onChange={(e) => {
                const val = e.target.value;
                setConfirmingReset(false);
                if (val === 'benchmark' || val === 'regional') onSwitchScenario(val);
              }}
              className="rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-100"
            >
              <option value="benchmark">Canonical Benchmark (3×3, Simulated)</option>
              <option value="regional">Regional Cold-Chain Network (4×3, Simulated)</option>
            </select>
            {!confirmingReset ? (
              <button
                type="button"
                onClick={() => setConfirmingReset(true)}
                className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
              >
                Reset simulation
              </button>
            ) : (
              <div role="group" aria-label="Confirm simulation reset" className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingReset(false);
                    onResetScenario();
                  }}
                  className="rounded border border-rose-400/70 bg-rose-700 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-800"
                >
                  Confirm reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        </div>

        <nav
          aria-label="Primary destinations"
          className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 pb-3 sm:px-6"
        >
          <ul className="flex flex-wrap gap-2">
            {DESTINATIONS.map((dest) => {
              const active = dest.id === activeDestination;
              return (
                <li key={dest.id}>
                  <button
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onSelectDestination(dest.id)}
                    className={
                      active
                        ? 'rounded border border-emerald-400 bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white'
                        : 'rounded border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-500 hover:text-white'
                    }
                  >
                    {dest.label}
                    {dest.id === 'decisions' && urgentCount > 0 ? ` (${urgentCount})` : ''}
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="text-xs text-slate-400">
            Ref. Date: <span className="font-mono text-slate-200">{referenceDate}</span> · Sim v{scenarioVersion}
          </p>
        </nav>
      </header>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 focus:outline-none sm:px-6">
        {recoveryNotice && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-3 rounded border border-amber-500/60 bg-amber-950/50 px-4 py-2.5 text-xs text-amber-100"
          >
            <span>{recoveryNotice}</span>
            <button
              type="button"
              onClick={onDismissRecoveryNotice}
              className="rounded border border-amber-500/40 px-2 py-0.5 font-semibold hover:bg-amber-900/50"
            >
              Dismiss
            </button>
          </div>
        )}

        {storageWarning && (
          <div
            role="alert"
            aria-label="Persistence warning"
            className="mb-4 flex items-center justify-between gap-3 rounded border border-amber-500/60 bg-amber-950/50 px-4 py-2.5 text-xs text-amber-100"
          >
            <span>{storageWarning}</span>
            <button
              type="button"
              onClick={onDismissStorageWarning}
              className="rounded border border-amber-500/40 px-2 py-0.5 font-semibold hover:bg-amber-900/50"
            >
              Dismiss
            </button>
          </div>
        )}

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            aria-label="Action feedback"
            className={
              feedback.type === 'error'
                ? 'mb-4 flex items-center justify-between gap-3 rounded border border-rose-500/60 bg-rose-950/60 px-4 py-2.5 text-xs text-rose-100'
                : 'mb-4 flex items-center justify-between gap-3 rounded border border-emerald-500/60 bg-emerald-950/50 px-4 py-2.5 text-xs text-emerald-100'
            }
          >
            <span>{feedback.message}</span>
            <button
              type="button"
              onClick={onDismissFeedback}
              className="rounded border border-current/30 px-2 py-0.5 font-semibold hover:bg-slate-800/60"
            >
              Dismiss
            </button>
          </div>
        )}

        {children}
      </main>

      <footer className="border-t border-slate-800 bg-slate-900">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-slate-400 sm:px-6">
          <span>MedFlow — Decision-support simulation only; not a clinical system</span>
          <span>Standalone deterministic core · USD currency · No live patient or hospital data</span>
        </div>
      </footer>
    </div>
  );
}
