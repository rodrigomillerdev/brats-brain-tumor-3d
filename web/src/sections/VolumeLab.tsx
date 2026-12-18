import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowUpRight, Info } from "lucide-react";
import { loadVolume, type LoadedManifest } from "../lib/volume";
import { formatNumber } from "../lib/cn";
import { BentoCard, BentoGrid } from "../components/Bento";
import { ScrollCounter } from "../components/ScrollCounter";
import { SectionHeader } from "../components/SectionHeader";
import { Badge } from "../components/ui";
import { VolumeViewer } from "../components/volume/VolumeViewer";
import { ViewerControls } from "../components/volume/ViewerControls";
import { SlicePanels } from "../components/volume/SlicePanels";
import { AXIS_COLORS, AXIS_LABELS, DEFAULT_SETTINGS, type SliceAxis, type ViewerSettings } from "../components/volume/types";
import { MetricsChart } from "../components/charts/MetricsChart";
import { LStarChart } from "../components/charts/LStarChart";
import { SpearmanHeatmap } from "../components/charts/SpearmanHeatmap";

const initialSettings = (manifest: LoadedManifest): ViewerSettings => {
  const [nz, ny, nx] = manifest.forma;
  const [cz, cy, cx] = manifest.centro_lesao;
  const volumeId = manifest.volumes.some((v) => v.id === DEFAULT_SETTINGS.volumeId) ? DEFAULT_SETTINGS.volumeId : manifest.volumes[0].id;
  return { ...DEFAULT_SETTINGS, volumeId, slices: { axial: cz / (nz - 1), coronal: cy / (ny - 1), sagittal: cx / (nx - 1) } };
};

export const VolumeLab = ({ manifest }: { manifest: LoadedManifest | null }) => (
  <section id="laboratorio" className="scroll-mt-24 space-y-10">
    <SectionHeader
      title="Onde os filtros discordam, a leitura fica frágil."
      highlight={["discordam,", "frágil."]}
      action={
        <a
          href="estudio.html"
          className="group inline-flex w-fit items-center gap-2 rounded-full bg-bone-50 px-5 py-2.5 text-sm font-semibold text-ink-950 outline-none transition-transform hover:scale-[1.03] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal"
        >
          Abrir o laboratório 3D completo
          <ArrowUpRight size={16} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </a>
      }
    >
      Volume de RM processado no notebook: N4, Non-Local Means, Perona-Malik, CLAHE 3D, Sobel, Scharr, LoG, Canny e LBP. Troque o filtro e a pseudo-cor, mova os cortes e incline o plano oblíquo.
    </SectionHeader>
    {manifest ? <Lab manifest={manifest} /> : <LabSkeleton />}
  </section>
);

const LabSkeleton = () => (
  <BentoGrid>
    <div className="h-[30rem] animate-pulse rounded-3xl border border-line bg-white/[0.03] lg:col-span-8" />
    <div className="h-[30rem] animate-pulse rounded-3xl border border-line bg-white/[0.03] lg:col-span-4" />
  </BentoGrid>
);

const Lab = ({ manifest }: { manifest: LoadedManifest }) => {
  const [settings, setSettings] = useState<ViewerSettings>(() => initialSettings(manifest));
  const [volume, setVolume] = useState<Uint8Array | null>(null);
  const [labels, setLabels] = useState<Uint8Array | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetSignal, setResetSignal] = useState(0);

  const patch = useCallback((next: Partial<ViewerSettings>) => setSettings((s) => ({ ...s, ...next })), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadVolume(manifest, settings.volumeId)
      .then((data) => !cancelled && (setVolume(data), setError(null)))
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [manifest, settings.volumeId]);

  useEffect(() => {
    loadVolume(manifest, "labels").then(setLabels).catch(() => setLabels(null));
  }, [manifest]);

  const info = manifest.volumes.find((v) => v.id === settings.volumeId);
  const names = useMemo(() => new Map(manifest.volumes.map((v) => [v.id, v.nome])), [manifest.volumes]);
  const lut = manifest.colormaps[settings.colormap] ?? manifest.colormaps.gray;
  const regions = new Map((manifest.divergencia_regioes ?? []).map((r) => [r.regiao, r]));
  const metric = (id: string) => manifest.metricas.find((m) => m.id === id);
  const flagged = manifest.auditoria_cores.filter((a) => !a["perceptualmente monotônico"]).map((a) => a.mapa);
  const [nz, ny, nx] = manifest.forma;

  return (
    <BentoGrid>
      {/* Visualizador 3D */}
      <BentoCard plain className="h-[26rem] p-0! sm:h-[34rem] md:col-span-6 lg:col-span-8 lg:h-[40rem]">
        <VolumeViewer manifest={manifest} volume={volume} labels={labels} settings={settings} resetSignal={resetSignal} />
        <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-4 sm:p-5">
          <div className="flex flex-wrap gap-1.5">
            <AnimatePresence mode="wait">
              <motion.span key={info?.id} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.2 }}>
                <Badge tone="signal">{info?.nome}</Badge>
              </motion.span>
            </AnimatePresence>
            <Badge>{settings.colormap}</Badge>
            <Badge>{settings.mode === "mip" ? "MIP" : "DVR"}</Badge>
            {loading && <Badge>carregando…</Badge>}
            {error && <Badge tone="warn">{error}</Badge>}
          </div>
          <Badge>
            {nx}×{ny}×{nz} · {manifest.spacing_mm.map((s) => formatNumber(s, 1)).join("/")} mm
          </Badge>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-wrap gap-3 p-4 font-mono text-[11px] text-bone-400 sm:p-5">
          {(Object.keys(AXIS_LABELS) as SliceAxis[]).map((axis) => (
            <span key={axis} className="flex items-center gap-1.5">
              <span className="h-px w-4" style={{ background: AXIS_COLORS[axis] }} />
              {AXIS_LABELS[axis]}
            </span>
          ))}
          {settings.clip.enabled && (
            <span className="flex items-center gap-1.5">
              <span className="h-px w-4" style={{ background: AXIS_COLORS.oblique }} />
              Oblíquo
            </span>
          )}
        </div>
      </BentoCard>

      {/* Controles */}
      <BentoCard className="md:col-span-6 lg:col-span-4 lg:h-[40rem] lg:overflow-y-auto" data-lenis-prevent-wheel>
        <ViewerControls manifest={manifest} settings={settings} onChange={patch} onReset={() => setResetSignal((n) => n + 1)} />
      </BentoCard>

      {/* Cortes 2D */}
      <BentoCard className="space-y-4 md:col-span-6 lg:col-span-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-lg font-semibold tracking-tight text-bone-50">Cortes ortogonais</h3>
          <p className="text-xs text-bone-400">Clique ou arraste num corte para mover os outros dois.</p>
        </div>
        <SlicePanels
          forma={manifest.forma}
          spacing={manifest.spacing_mm}
          volume={volume}
          labels={labels}
          lut={lut}
          settings={settings}
          onSlicesChange={(slices) => patch({ slices })}
        />
        {info && (
          <p className="flex gap-2 text-xs text-bone-400">
            <Info size={14} className="mt-0.5 shrink-0" /> {info.descricao}
          </p>
        )}
      </BentoCard>

      {/* Números-chave */}
      <BentoCard className="grid grid-cols-2 gap-x-4 gap-y-6 md:col-span-6 lg:col-span-4">
        <Stat label="bordas contestadas na fronteira da lesão" value={regions.get("fronteira da lesão")?.["% bordas contestadas"]} decimals={1} suffix="%" />
        <Stat label="no interior homogêneo" value={regions.get("interior homogêneo")?.["% bordas contestadas"]} decimals={1} suffix="%" />
        <Stat label="Dice após N4 (antes do N4)" value={metric("n4")?.dice_ingenuo ?? undefined} decimals={2} note={metric("original")?.dice_ingenuo} />
        <Stat label="AUROC de borda · Canny" value={metric("canny")?.auroc_borda} decimals={3} />
        <p className="col-span-2 border-t border-line pt-4 font-mono text-[11px] leading-relaxed text-bone-500">
          fonte: {manifest.fonte}
          <br />
          {manifest.origem === "notebook" ? `gerado em ${new Date(manifest.gerado_em).toLocaleString("pt-BR")}` : "rode o notebook para dados completos"}
        </p>
      </BentoCard>

      {/* Métricas */}
      <BentoCard className="space-y-4 md:col-span-6 lg:col-span-7">
        <h3 className="text-lg font-semibold tracking-tight text-bone-50">Métricas por filtro</h3>
        <MetricsChart metrics={manifest.metricas} volumes={manifest.volumes} selectedId={settings.volumeId} onSelect={(volumeId) => patch({ volumeId })} />
      </BentoCard>

      {/* Pseudo-cores */}
      <BentoCard className="space-y-4 md:col-span-6 lg:col-span-5">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-bone-50">Luminância das pseudo-cores</h3>
          <p className="mt-1 text-xs text-bone-400">O olho lê intensidade pelo L*. Curva que sobe e desce = bordas que não existem.</p>
        </div>
        <LStarChart lstar={manifest.lstar} flagged={flagged.length ? flagged : ["jet"]} />
      </BentoCard>

      {/* Spearman */}
      <BentoCard className="space-y-4 md:col-span-3 lg:col-span-5">
        <div>
          <h3 className="text-lg font-semibold tracking-tight text-bone-50">Redundância entre filtros</h3>
          <p className="mt-1 text-xs text-bone-400">Spearman voxel a voxel. Blocos quentes = filtros que dizem a mesma coisa.</p>
        </div>
        <SpearmanHeatmap ids={manifest.spearman.ids} matrix={manifest.spearman.matriz} names={names} />
      </BentoCard>

      {/* Leitura da divergência */}
      <BentoCard className="space-y-4 md:col-span-3 lg:col-span-7">
        <h3 className="text-lg font-semibold tracking-tight text-bone-50">Como ler o mapa de divergência</h3>
        <div className="grid gap-3 text-sm text-bone-300 sm:grid-cols-3">
          {[
            ["Consenso", "Média dos postos de Sobel, Scharr, LoG e Canny. Alto = todos veem borda."],
            ["Divergência", "Desvio dos postos. Sozinha é quase constante: no tecido liso mede ruído."],
            ["Contestada", "Consenso alto e divergência no quartil superior. É aqui que o filtro muda a resposta."],
          ].map(([title, body]) => (
            <div key={title} className="rounded-2xl border border-line bg-white/[0.02] p-4">
              <p className="mb-1 font-semibold text-bone-50">{title}</p>
              <p className="text-xs leading-relaxed">{body}</p>
            </div>
          ))}
        </div>
        {manifest.divergencia_regioes && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[28rem] text-left text-xs">
              <thead className="font-mono text-[10px] uppercase tracking-wider text-bone-500">
                <tr>
                  <th className="py-2 font-normal">região</th>
                  <th className="py-2 text-right font-normal">consenso</th>
                  <th className="py-2 text-right font-normal">divergência</th>
                  <th className="py-2 text-right font-normal">contestadas</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums text-bone-200">
                {manifest.divergencia_regioes.map((r) => (
                  <tr key={r.regiao} className="border-t border-line">
                    <td className="py-2 font-sans text-bone-300">{r.regiao}</td>
                    <td className="py-2 text-right">{formatNumber(r["consenso de borda"], 2)}</td>
                    <td className="py-2 text-right">{formatNumber(r.div_bordas, 3)}</td>
                    <td className="py-2 text-right">{formatNumber(r["% bordas contestadas"], 1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </BentoCard>
    </BentoGrid>
  );
};

const Stat = ({ label, value, decimals, suffix, note }: { label: string; value?: number; decimals: number; suffix?: string; note?: number | null }) => (
  <div className="space-y-1">
    <p className="text-[clamp(1.8rem,3vw,2.4rem)] font-semibold leading-none tracking-tight text-bone-50">
      {value === undefined ? <span className="text-bone-600">—</span> : <ScrollCounter value={value} decimals={decimals} suffix={suffix} />}
    </p>
    <p className="text-xs leading-snug text-bone-400">
      {label}
      {typeof note === "number" && <span className="font-mono tabular-nums text-bone-500"> · {formatNumber(note, 2)}</span>}
    </p>
  </div>
);
