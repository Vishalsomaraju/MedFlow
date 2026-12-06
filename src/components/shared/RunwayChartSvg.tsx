import type { RiskLevel, StockoutResult } from '@shared/contracts/domain';
import { formatDays } from '@/lib/format/formatters';

interface RunwayChartSvgProps {
  readonly stockouts: readonly StockoutResult[];
}

const BAR_COLORS: Record<RiskLevel, string> = {
  Critical: '#f43f5e',
  Warning: '#f59e0b',
  Watch: '#38bdf8',
  Healthy: '#10b981',
  Unknown: '#94a3b8',
};

const MAX_BAR_DAYS = 30;

export function RunwayChartSvg({ stockouts }: RunwayChartSvgProps) {
  const visible = stockouts.slice(0, 9);
  const rowHeight = 28;
  const chartHeight = Math.max(80, visible.length * rowHeight + 24);
  const chartWidth = 560;
  const labelWidth = 148;
  const barAreaWidth = 340;

  if (visible.length === 0) {
    return <p className="text-sm text-slate-300">No inventory stockout predictions available.</p>;
  }

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">
          Stock Runway vs. Supplier Lead Time (days)
        </h3>
        <span className="text-xs text-slate-400">Vertical tick marks lead time</span>
      </div>

      <table className="sr-only" aria-label="Stock runway versus supplier lead time table">
        <thead>
          <tr>
            <th>Facility and Medicine</th>
            <th>Runway</th>
            <th>Lead Time</th>
            <th>Risk</th>
          </tr>
        </thead>
        <tbody>
          {visible.map((s) => (
            <tr key={`${s.facilityId}-${s.medicineId}`}>
              <td>{s.facilityId} {s.medicineId}</td>
              <td>{formatDays(s.effectiveDaysOfCover)}</td>
              <td>{s.leadTimeDays} days</td>
              <td>{s.riskLevel}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <svg
        viewBox={`0 0 ${chartWidth} ${chartHeight}`}
        aria-hidden="true"
        role="presentation"
        className="w-full"
      >
        {visible.map((item, idx) => {
          const y = 14 + idx * rowHeight;
          const days = item.effectiveDaysOfCover ?? 0;
          const clamped = Math.min(MAX_BAR_DAYS, Math.max(0, days));
          const barW = Math.max(2, (clamped / MAX_BAR_DAYS) * barAreaWidth);
          const leadX = labelWidth + Math.min(barAreaWidth, (item.leadTimeDays / MAX_BAR_DAYS) * barAreaWidth);
          const textX = labelWidth + barAreaWidth + 10;

          return (
            <g key={`${item.facilityId}-${item.medicineId}`}>
              <text x={4} y={y + 13} fill="#cbd5e1" fontSize="11" fontWeight="600">
                {item.facilityId} · {item.medicineId}
              </text>
              <rect x={labelWidth} y={y + 2} width={barAreaWidth} height={14} rx={2} fill="#0f172a" />
              <rect
                x={labelWidth}
                y={y + 2}
                width={item.effectiveDaysOfCover === null ? 0 : barW}
                height={14}
                rx={2}
                fill={BAR_COLORS[item.riskLevel]}
              />
              <line x1={leadX} y1={y} x2={leadX} y2={y + 18} stroke="#e2e8f0" strokeWidth={1.5} strokeDasharray="2,2" />
              <text x={textX} y={y + 13} fill="#f8fafc" fontSize="11" fontWeight="600">
                {formatDays(item.effectiveDaysOfCover)} ({item.riskLevel})
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
