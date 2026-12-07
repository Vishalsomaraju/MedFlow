import { useEffect, useMemo, useState } from 'react';
import type { SupplyExplanation } from '@shared/contracts/explanation';
import type { NetworkEvaluation } from '@shared/contracts/lifecycle';
import type { TransferProposal } from '@shared/contracts/redistribution';
import { generateDeterministicExplanation } from '@/lib/compute/explanationEngine';
import { buildExplanationRequestPayload, fetchServerExplanation } from '@/services/apiService';

interface ExplanationPanelProps {
  readonly evaluation: NetworkEvaluation;
  readonly proposals: readonly TransferProposal[];
}

export function ExplanationPanel({ evaluation, proposals }: ExplanationPanelProps) {
  const deterministic = useMemo(
    () => generateDeterministicExplanation(evaluation),
    [evaluation],
  );
  const [serverExplanation, setServerExplanation] = useState<SupplyExplanation | null>(null);
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  const stateSignature = `${evaluation.scenario.id}:v${evaluation.scenario.version}:${proposals.map((p) => `${p.id}=${p.status}`).join(',')}`;

  useEffect(() => {
    setServerExplanation(null);
    setStatusNote(null);
  }, [stateSignature]);

  const activeExplanation = serverExplanation ?? deterministic;

  async function handleEnhanceSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsLoading(true);
    setStatusNote(null);
    const payload = buildExplanationRequestPayload(evaluation.scenario, proposals, question);
    const result = await fetchServerExplanation(payload);
    setIsLoading(false);

    if (!result) {
      setStatusNote('Optional server API unavailable; displaying deterministic engine explanation.');
      return;
    }
    setServerExplanation(result);
    if (result.generatedBy === 'deterministic') {
      setStatusNote('Gemini unavailable or unconfigured; displaying server-verified deterministic explanation.');
    }
  }

  return (
    <section
      aria-labelledby="explanation-panel-heading"
      className="rounded-lg border border-slate-800 bg-slate-900/70 p-4 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
        <div>
          <h3 id="explanation-panel-heading" className="text-sm font-semibold text-white">
            Decision Explanation Brief
          </h3>
          <p className="text-slate-400">
            Source:{' '}
            <span className="font-semibold text-slate-200">
              {activeExplanation.generatedBy === 'gemini'
                ? 'Gemini wording (verified against server-recomputed facts)'
                : 'Deterministic rules engine (works offline)'}
            </span>
          </p>
        </div>

        <form onSubmit={(e) => void handleEnhanceSubmit(e)} className="flex flex-wrap items-center gap-2">
          <label htmlFor="explanation-question" className="sr-only">
            Optional focus question
          </label>
          <input
            id="explanation-question"
            type="text"
            maxLength={300}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Optional focus note (e.g. cold-chain)"
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-400 sm:w-56"
          />
          <button
            type="submit"
            disabled={isLoading}
            className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-60"
          >
            {isLoading ? 'Refreshing…' : 'Optional AI Wording'}
          </button>
        </form>
      </div>

      {statusNote && (
        <p role="status" aria-label="Explanation source notice" className="mt-2 text-amber-200">
          {statusNote}
        </p>
      )}

      <p className="mt-3 font-medium text-slate-100">{activeExplanation.summary}</p>

      <div className="mt-3 grid gap-3 md:grid-cols-2">
        <ExplanationList title="Why Facilities Are at Risk" items={activeExplanation.whyAtRisk} />
        <ExplanationList title="Donor Pass & Rejection Decisions" items={activeExplanation.donorDecisions} />
        <ExplanationList title="Transfer Quantity Caps" items={activeExplanation.quantityCaps} />
        <ExplanationList title="Procurement Guidance" items={activeExplanation.procurementGuidance} />
      </div>
    </section>
  );
}

function ExplanationList({
  title,
  items,
}: {
  readonly title: string;
  readonly items: readonly string[];
}) {
  return (
    <div className="rounded border border-slate-800 bg-slate-950/70 p-3">
      <h4 className="font-semibold text-slate-200">{title}</h4>
      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-slate-300">
        {items.map((line, idx) => (
          <li key={`${title}-${idx}`}>{line}</li>
        ))}
      </ul>
    </div>
  );
}
