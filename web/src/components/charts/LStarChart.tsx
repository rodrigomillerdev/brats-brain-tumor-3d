import { useState } from "react";
import type { PointerEvent } from "react";
import { cn, formatNumber } from "../../lib/cn";

/** Cor fixa por mapa (ordem categórica validada para fundo escuro), nunca pela posição na lista. */
const SERIES_COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"];

const W = 420;
const H = 220;
const PAD = { l: 34, r: 64, t: 12, b: 26 };

type Props = { lstar: Record<string, number[]>; flagged: string[] };

export const LStarChart = ({ lstar, flagged }: Props) => {
  const ids = Object.keys(lstar);
  const color = (id: string) => SERIES_COLORS[ids.indexOf(id) % SERIES_COLORS.length];
  const [active, setActive] = useState<string[]>(() => ["gray", "viridis", "jet"].filter((id) => ids.includes(id)));
  const [cursor, setCursor] = useState<number | null>(null);

  const points = lstar[ids[0]]?.length ?? 32;
  const x = (i: number) => PAD.l + (i / (points - 1)) * (W - PAD.l - PAD.r);
  const y = (v: number) => PAD.t + (1 - v / 100) * (H - PAD.t - PAD.b);
  const path = (values: number[]) => values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");

  const toggle = (id: string) => setActive((current) => (current.includes(id) ? current.filter((c) => c !== id) : [...current, id]));

  const track = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - rect.left) / rect.width) * W;
    const i = Math.round(((px - PAD.l) / (W - PAD.l - PAD.r)) * (points - 1));
    setCursor(i >= 0 && i < points ? i : null);
  };

  // Rótulos diretos no fim da linha só quando há até 4 séries, afastados para não colidir
  const endLabels = active.length <= 4
    ? active
        .map((id) => ({ id, y: y(lstar[id][points - 1]) }))
        .sort((a, b) => a.y - b.y)
        .reduce<{ id: string; y: number }[]>((acc, label) => {
          const previous = acc[acc.length - 1];
          acc.push({ ...label, y: previous && label.y - previous.y < 13 ? previous.y + 13 : label.y });
          return acc;
        }, [])
    : [];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Séries do gráfico">
        {ids.map((id) => {
          const on = active.includes(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(id)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] outline-none transition-[border-color,color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
                on ? "border-white/20 text-bone-100" : "border-line text-bone-500 hover:text-bone-300",
              )}
            >
              <span className="size-2 rounded-full" style={{ background: on ? color(id) : "transparent", boxShadow: `inset 0 0 0 1.5px ${color(id)}` }} />
              {id}
              {flagged.includes(id) && <span className="text-coral">!</span>}
            </button>
          );
        })}
      </div>

      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-pan-y" onPointerMove={track} onPointerLeave={() => setCursor(null)} role="img" aria-label="Luminância perceptual L* ao longo de cada mapa de cor">
          {[0, 25, 50, 75, 100].map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="white" strokeOpacity={v === 0 ? 0.2 : 0.06} />
              <text x={PAD.l - 8} y={y(v) + 3} textAnchor="end" className="fill-bone-500 font-mono text-[9px]">
                {v}
              </text>
            </g>
          ))}
          <text x={PAD.l} y={H - 6} className="fill-bone-500 font-mono text-[9px]">início da escala</text>
          <text x={W - PAD.r} y={H - 6} textAnchor="end" className="fill-bone-500 font-mono text-[9px]">fim</text>

          {active.map((id) => (
            <path key={id} d={path(lstar[id])} fill="none" stroke={color(id)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          ))}
          {endLabels.map(({ id, y: ly }) => (
            <text key={id} x={W - PAD.r + 8} y={ly + 3} className="fill-bone-200 font-mono text-[10px]">
              {id}
            </text>
          ))}

          {cursor !== null && (
            <g>
              <line x1={x(cursor)} x2={x(cursor)} y1={PAD.t} y2={H - PAD.b} stroke="white" strokeOpacity={0.3} />
              {active.map((id) => (
                <circle key={id} cx={x(cursor)} cy={y(lstar[id][cursor])} r={4} fill={color(id)} stroke="#0c0f12" strokeWidth={2} />
              ))}
            </g>
          )}
        </svg>

        {cursor !== null && active.length > 0 && (
          <div
            className="pointer-events-none absolute top-2 rounded-xl border border-line bg-ink-950/95 px-3 py-2 font-mono text-[11px] shadow-xl backdrop-blur"
            style={{ left: `${(x(cursor) / W) * 100}%`, transform: cursor > points / 2 ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
          >
            <p className="mb-1 text-bone-500">posição {formatNumber(cursor / (points - 1), 2)}</p>
            {active.map((id) => (
              <p key={id} className="flex items-center justify-between gap-4 text-bone-200">
                <span className="flex items-center gap-1.5">
                  <span className="size-2 rounded-full" style={{ background: color(id) }} />
                  {id}
                </span>
                <span className="tabular-nums">L* {formatNumber(lstar[id][cursor], 1)}</span>
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
