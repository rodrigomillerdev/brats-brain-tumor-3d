import { useState } from "react";
import { motion } from "motion/react";
import type { MetricRow, VolumeInfo } from "../../lib/volume";
import { cn, formatNumber } from "../../lib/cn";
import { Segmented } from "../ui";

type MetricKey = "auroc_borda" | "snr_sb" | "cnr_lesao" | "dice_ingenuo" | "tempo_s";

const METRICS: Record<MetricKey, { label: string; hint: string; decimals: number; unit?: string; lowerIsBetter?: boolean }> = {
  auroc_borda: { label: "AUROC borda", hint: "Separação entre voxels de fronteira e o resto (0,5 = acaso).", decimals: 3 },
  snr_sb: { label: "SNR", hint: "Média ÷ desvio na substância branca.", decimals: 1 },
  cnr_lesao: { label: "CNR", hint: "Contraste lesão × substância branca, em desvios.", decimals: 1 },
  dice_ingenuo: { label: "Dice", hint: "Segmentação por limiar multi-Otsu vs. lesão real.", decimals: 3 },
  tempo_s: { label: "Tempo", hint: "Segundos de CPU no notebook.", decimals: 2, unit: " s", lowerIsBetter: true },
};

const BAR = "#338ced";
const BAR_SELECTED = "#8ef0c8";

type Props = {
  metrics: MetricRow[];
  volumes: VolumeInfo[];
  selectedId: string;
  onSelect: (id: string) => void;
};

export const MetricsChart = ({ metrics, volumes, selectedId, onSelect }: Props) => {
  const [metric, setMetric] = useState<MetricKey>("auroc_borda");
  const [hovered, setHovered] = useState<string | null>(null);
  const names = new Map(volumes.map((v) => [v.id, v.nome]));
  const config = METRICS[metric];

  const rows = metrics
    .map((m) => ({ id: m.id, value: m[metric] }))
    .filter((r): r is { id: string; value: number } => typeof r.value === "number")
    .sort((a, b) => (config.lowerIsBetter ? a.value - b.value : b.value - a.value));
  const max = Math.max(...rows.map((r) => r.value), 1e-9);
  const best = rows[0]?.id;

  return (
    <div className="space-y-4">
      <div className="-mx-1 overflow-x-auto px-1">
        <Segmented
          label="Métrica"
          layoutId="metric-tab"
          size="sm"
          value={metric}
          onChange={setMetric}
          options={(Object.keys(METRICS) as MetricKey[]).map((value) => ({ value, label: METRICS[value].label }))}
        />
      </div>
      <p className="text-xs text-bone-400">{config.hint} Clique numa barra para abrir o filtro no 3D.</p>

      {rows.length === 0 ? (
        <div className="grid h-48 place-items-center rounded-2xl border border-dashed border-line text-center text-sm text-bone-500">
          Rode o Notebook 1 para gerar as métricas
          <br />
          (o fallback do navegador não tem verdade de referência).
        </div>
      ) : (
        <ul className="space-y-1" onPointerLeave={() => setHovered(null)}>
          {rows.map((row) => {
            const selected = row.id === selectedId;
            const showValue = selected || row.id === hovered || row.id === best;
            return (
              <li key={row.id}>
                <button
                  type="button"
                  onPointerEnter={() => setHovered(row.id)}
                  onFocus={() => setHovered(row.id)}
                  onClick={() => onSelect(row.id)}
                  aria-pressed={selected}
                  aria-label={`${names.get(row.id) ?? row.id}: ${formatNumber(row.value, config.decimals)}${config.unit ?? ""}`}
                  className={cn(
                    "grid w-full grid-cols-[7.5rem_1fr_4.5rem] items-center gap-3 rounded-xl px-2 py-1.5 text-left outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-signal/70 sm:grid-cols-[9rem_1fr_4.5rem]",
                    hovered === row.id ? "bg-white/[0.05]" : "bg-transparent",
                  )}
                >
                  <span className={cn("truncate text-xs", selected ? "text-bone-50" : "text-bone-300")}>{names.get(row.id) ?? row.id}</span>
                  <span className="relative h-2.5">
                    <motion.span
                      className="absolute inset-y-0 left-0 rounded-r-[4px]"
                      style={{ background: selected ? BAR_SELECTED : BAR }}
                      initial={false}
                      animate={{ width: `${Math.max((row.value / max) * 100, 1.5)}%` }}
                      transition={{ type: "spring", stiffness: 180, damping: 26 }}
                    />
                  </span>
                  <span className={cn("text-right font-mono text-xs tabular-nums transition-opacity duration-150", showValue ? "text-bone-100 opacity-100" : "opacity-0")}>
                    {formatNumber(row.value, config.decimals)}
                    {config.unit}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
};
