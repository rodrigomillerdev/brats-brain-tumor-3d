import { useState } from "react";
import { formatNumber } from "../../lib/cn";

/** Divergente: azul (−1) ↔ cinza neutro (0) ↔ laranja (+1). */
const NEG = [51, 140, 237];
const MID = [56, 56, 56];
const POS = [231, 102, 36];

const cellColor = (rho: number) => {
  const t = Math.min(1, Math.abs(rho));
  const end = rho < 0 ? NEG : POS;
  const [r, g, b] = MID.map((m, i) => Math.round(m + (end[i] - m) * t));
  return `rgb(${r} ${g} ${b})`;
};

type Props = { ids: string[]; matrix: number[][]; names: Map<string, string> };

export const SpearmanHeatmap = ({ ids, matrix, names }: Props) => {
  const [hover, setHover] = useState<[number, number] | null>(null);
  if (!ids.length) {
    return <p className="text-sm text-bone-500">Disponível após rodar o notebook.</p>;
  }
  const label = (id: string) => names.get(id) ?? id;

  return (
    <div className="space-y-3">
      <div className="grid gap-[2px]" style={{ gridTemplateColumns: `repeat(${ids.length}, minmax(0, 1fr))` }} onPointerLeave={() => setHover(null)}>
        {matrix.flatMap((row, i) =>
          row.map((rho, j) => (
            <button
              key={`${i}-${j}`}
              type="button"
              aria-label={`${label(ids[i])} × ${label(ids[j])}: rho ${formatNumber(rho, 2)}`}
              onPointerEnter={() => setHover([i, j])}
              onFocus={() => setHover([i, j])}
              className="aspect-square rounded-[4px] outline-none transition-transform duration-100 hover:scale-110 focus-visible:ring-2 focus-visible:ring-signal"
              style={{ background: cellColor(rho), opacity: hover && hover[0] !== i && hover[1] !== j ? 0.55 : 1 }}
            />
          )),
        )}
      </div>
      <div className="flex min-h-10 items-center justify-between gap-3 text-xs">
        <p className="text-bone-300">
          {hover ? (
            <>
              <span className="text-bone-50">{label(ids[hover[0]])}</span> × <span className="text-bone-50">{label(ids[hover[1]])}</span>
              <span className="ml-2 font-mono tabular-nums text-bone-100">ρ = {formatNumber(matrix[hover[0]][hover[1]], 3)}</span>
            </>
          ) : (
            "Passe o cursor numa célula."
          )}
        </p>
        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] text-bone-500">
          −1
          <span className="h-2 w-16 rounded-full" style={{ background: `linear-gradient(90deg, ${cellColor(-1)}, ${cellColor(0)}, ${cellColor(1)})` }} />
          +1
        </div>
      </div>
    </div>
  );
};
