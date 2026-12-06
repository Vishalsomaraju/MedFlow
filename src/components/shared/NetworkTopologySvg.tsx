import type { Facility, TransportRoute } from '@shared/contracts/domain';
import type { TransferProposal } from '@shared/contracts/redistribution';

interface NetworkTopologySvgProps {
  readonly facilities: readonly Facility[];
  readonly routes: readonly TransportRoute[];
  readonly proposals: readonly TransferProposal[];
}

export function NetworkTopologySvg({
  facilities,
  routes,
  proposals,
}: NetworkTopologySvgProps) {
  const positioned = facilities.filter(
    (f): f is Facility & { readonly x: number; readonly y: number } =>
      typeof f.x === 'number' && typeof f.y === 'number',
  );
  if (positioned.length === 0) return null;

  const facMap = new Map(positioned.map((f) => [f.id, f]));

  return (
    <div className="rounded-lg border border-slate-800 bg-slate-900/70 p-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-white">
          Simulated Facility &amp; Route Topology
        </h3>
        <span className="text-xs text-slate-400">
          Solid green: active proposal · Dashed grey: route link
        </span>
      </div>

      <ul className="sr-only" aria-label="Facility and transfer topology summary">
        {positioned.map((f) => (
          <li key={f.id}>
            {f.id} ({f.name}, {f.region}): {f.hasColdChain ? 'Cold-chain equipped' : 'Ambient storage only'}.
          </li>
        ))}
        {proposals.map((p) => (
          <li key={p.id}>
            Proposal {p.id}: {p.transferUnits} {p.unit} of {p.medicineId} from {p.sourceFacilityId} to {p.targetFacilityId}, status {p.status}.
          </li>
        ))}
      </ul>

      <svg
        viewBox="0 0 480 230"
        aria-hidden="true"
        role="presentation"
        className="w-full rounded border border-slate-800 bg-slate-950"
      >
        {routes.map((r) => {
          const src = facMap.get(r.fromFacilityId);
          const dst = facMap.get(r.toFacilityId);
          if (!src || !dst) return null;
          return (
            <line
              key={`${r.fromFacilityId}->${r.toFacilityId}`}
              x1={src.x}
              y1={src.y}
              x2={dst.x}
              y2={dst.y}
              stroke="#334155"
              strokeWidth={1.2}
              strokeDasharray="3,3"
            />
          );
        })}

        {proposals.map((p, index) => {
          const src = facMap.get(p.sourceFacilityId);
          const dst = facMap.get(p.targetFacilityId);
          if (!src || !dst) return null;
          const active = p.status !== 'rejected' && p.status !== 'stale';
          const offset = (index % 2 === 0 ? -1 : 1) * 10;
          const midX = (src.x + dst.x) / 2;
          const midY = (src.y + dst.y) / 2 + offset;
          return (
            <g key={p.id}>
              <line
                x1={src.x}
                y1={src.y}
                x2={dst.x}
                y2={dst.y}
                stroke={active ? '#10b981' : '#64748b'}
                strokeWidth={active ? 2.4 : 1.4}
              />
              <text
                x={midX}
                y={midY}
                fill={active ? '#6ee7b7' : '#94a3b8'}
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
              >
                {p.transferUnits} {p.medicineId}
              </text>
            </g>
          );
        })}

        {positioned.map((f) => (
          <g key={f.id}>
            <circle
              cx={f.x}
              cy={f.y}
              r={21}
              fill="#0f172a"
              stroke={f.hasColdChain ? '#10b981' : '#f59e0b'}
              strokeWidth={2}
            />
            <text x={f.x} y={f.y + 4} fill="#f8fafc" fontSize="10" fontWeight="700" textAnchor="middle">
              {f.id}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}
