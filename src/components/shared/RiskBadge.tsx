import type { RiskLevel, TransferStatus } from '@shared/contracts/domain';
import { formatTransferStatus } from '@/lib/format/formatters';

const RISK_STYLES: Record<RiskLevel, { readonly symbol: string; readonly classes: string }> = {
  Critical: {
    symbol: '▲',
    classes: 'border-rose-500/60 bg-rose-950/70 text-rose-200',
  },
  Warning: {
    symbol: '◆',
    classes: 'border-amber-500/60 bg-amber-950/70 text-amber-200',
  },
  Watch: {
    symbol: '●',
    classes: 'border-sky-500/60 bg-sky-950/70 text-sky-200',
  },
  Healthy: {
    symbol: '✓',
    classes: 'border-emerald-500/50 bg-emerald-950/60 text-emerald-200',
  },
  Unknown: {
    symbol: '?',
    classes: 'border-slate-500/60 bg-slate-800 text-slate-200',
  },
};

export function RiskBadge({ level }: { readonly level: RiskLevel }) {
  const cfg = RISK_STYLES[level];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-semibold ${cfg.classes}`}
    >
      <span aria-hidden="true">{cfg.symbol}</span>
      <span>{level}</span>
    </span>
  );
}

const STATUS_STYLES: Record<TransferStatus, { readonly symbol: string; readonly classes: string }> = {
  proposed: { symbol: '○', classes: 'border-slate-600 bg-slate-800 text-slate-200' },
  approved: { symbol: '◐', classes: 'border-emerald-500/60 bg-emerald-950/60 text-emerald-200' },
  dispatched: { symbol: '▸', classes: 'border-sky-500/60 bg-sky-950/60 text-sky-200' },
  received: { symbol: '✓', classes: 'border-emerald-400/70 bg-emerald-900/60 text-emerald-100' },
  rejected: { symbol: '✕', classes: 'border-rose-500/50 bg-rose-950/60 text-rose-200' },
  stale: { symbol: '!', classes: 'border-amber-500/50 bg-amber-950/60 text-amber-200' },
};

export function TransferStatusBadge({ status }: { readonly status: TransferStatus }) {
  const cfg = STATUS_STYLES[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 text-xs font-semibold ${cfg.classes}`}
    >
      <span aria-hidden="true">{cfg.symbol}</span>
      <span>{formatTransferStatus(status)}</span>
    </span>
  );
}
