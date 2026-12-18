import { useMemo, useRef } from "react";
import type { ReactNode } from "react";
import { motion } from "motion/react";
import { AlertTriangle, Box, Circle, FileUp, FolderOpen, Layers, Scissors, Slice, Sparkles, SquareDashed, Triangle } from "lucide-react";
import { cn, formatNumber } from "../lib/cn";
import { lutToCss } from "../lib/colormaps";
import { Badge, Segmented, Slider, Toggle } from "../components/ui";
import { BROWSER_FILTERS, defaultParams } from "./filters/defs";
import type { FilterChoice } from "./filters/useFilter";
import type { CutMode, MeshData, StudioState, StudioVolume, Vec3 } from "./types";

type Patch = (patch: Partial<StudioState>) => void;

export const PanelSection = ({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) => (
  <section className="space-y-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-[13px] font-semibold text-bone-100">{title}</h3>
      {aside}
    </div>
    {children}
  </section>
);

/* ================================================================ Dados */

type DataPanelProps = {
  volume: StudioVolume | null;
  loading: string | null;
  onNifti: (files: File[]) => void;
  onDicom: (files: File[]) => void;
  onSeg: (file: File) => void;
  onNotebook: () => void;
};

export const DataPanel = ({ volume, loading, onNifti, onDicom, onSeg, onNotebook }: DataPanelProps) => {
  const nifti = useRef<HTMLInputElement>(null);
  const seg = useRef<HTMLInputElement>(null);
  const dicomFolder = useRef<HTMLInputElement>(null);
  const dicomFiles = useRef<HTMLInputElement>(null);
  const pick = (ref: React.RefObject<HTMLInputElement | null>) => ref.current?.click();
  const files = (list: FileList | null) => (list ? Array.from(list) : []);

  const buttons: [string, ReactNode, () => void, string][] = [
    ["NIfTI (.nii / .nii.gz)", <FileUp size={15} />, () => pick(nifti), "volume + segmentação opcional (selecione os dois)"],
    ["Pasta DICOM", <FolderOpen size={15} />, () => pick(dicomFolder), "série sem compressão, ordenada por posição"],
    ["Arquivos DICOM", <Layers size={15} />, () => pick(dicomFiles), "selecione vários .dcm"],
    ["Segmentação NIfTI", <Sparkles size={15} />, () => pick(seg), "rótulos BraTS (1, 2, 4) sobre o volume atual"],
  ];

  return (
    <div className="space-y-5">
      <PanelSection title="Abrir dados">
        <div className="grid gap-2">
          {buttons.map(([label, icon, action, hint]) => (
            <button
              key={label}
              type="button"
              onClick={action}
              disabled={Boolean(loading)}
              className="group flex items-center gap-3 rounded-2xl border border-line bg-white/[0.03] px-3.5 py-3 text-left outline-none transition-[background-color,border-color,transform] duration-150 hover:border-white/20 hover:bg-white/[0.06] active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-signal/70 disabled:opacity-50"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-bone-300 transition-colors group-hover:text-signal">{icon}</span>
              <span>
                <span className="block text-[13px] text-bone-100">{label}</span>
                <span className="block text-[11px] text-bone-500">{hint}</span>
              </span>
            </button>
          ))}
          <button
            type="button"
            onClick={onNotebook}
            className="rounded-full border border-line px-4 py-2 text-[12px] text-bone-300 outline-none transition-colors hover:border-white/20 hover:text-bone-50 focus-visible:ring-2 focus-visible:ring-signal/70"
          >
            Voltar ao caso do notebook (BraTS)
          </button>
        </div>
        <p className="text-[11px] leading-relaxed text-bone-500">Ou arraste arquivos e pastas para qualquer lugar da tela. Nada sai do seu computador: tudo é lido no navegador.</p>
        <input ref={nifti} type="file" hidden multiple accept=".nii,.gz" onChange={(e) => (onNifti(files(e.target.files)), (e.target.value = ""))} />
        <input ref={seg} type="file" hidden accept=".nii,.gz" onChange={(e) => (e.target.files?.[0] && onSeg(e.target.files[0]), (e.target.value = ""))} />
        <input ref={dicomFiles} type="file" hidden multiple onChange={(e) => (onDicom(files(e.target.files)), (e.target.value = ""))} />
        <input
          ref={(el) => {
            dicomFolder.current = el;
            el?.setAttribute("webkitdirectory", "");
          }}
          type="file"
          hidden
          multiple
          onChange={(e) => (onDicom(files(e.target.files)), (e.target.value = ""))}
        />
      </PanelSection>

      {volume && (
        <PanelSection title="Volume atual" aside={<Badge tone={volume.source === "fallback" ? "warn" : "signal"}>{volume.source}</Badge>}>
          <dl className="space-y-1.5 font-mono text-[11px]">
            {volume.info.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[7.5rem_1fr] gap-2">
                <dt className="text-bone-500">{k}</dt>
                <dd className="break-words text-bone-200">{v}</dd>
              </div>
            ))}
          </dl>
        </PanelSection>
      )}
    </div>
  );
};

/* ================================================================ Cortes */

const CUTS: { value: CutMode; label: string; icon: ReactNode; hint: string }[] = [
  { value: "nenhum", label: "Sem corte", icon: <Box size={15} />, hint: "Volume inteiro." },
  { value: "ortogonal", label: "Ortogonal", icon: <Layers size={15} />, hint: "Três planos axial, coronal e sagital na mira (com as malhas do tumor, se houver)." },
  { value: "obliquo", label: "Oblíquo", icon: <Slice size={15} />, hint: "Plano em qualquer inclinação: azimute, elevação e deslocamento." },
  { value: "caixa", label: "Caixa", icon: <SquareDashed size={15} />, hint: "Recorta um paralelepípedo (ROI) em x, y e z." },
  { value: "esfera", label: "Keyhole", icon: <Circle size={15} />, hint: "Keyhole: abre uma esfera na mira e um túnel até a câmera — gire e o buraco acompanha." },
  { value: "octante", label: "Octante", icon: <Triangle size={15} />, hint: "Remove um oitavo do volume a partir da mira — o corte clássico de atlas." },
];

const RangePair = ({ label, axis, state, patch }: { label: string; axis: 0 | 1 | 2; state: StudioState; patch: Patch }) => {
  const setAxis = (which: "boxMin" | "boxMax", value: number) => {
    const next = [...state.cut[which]] as Vec3;
    next[axis] = value;
    patch({ cut: { ...state.cut, [which]: next } });
  };
  return (
    <div className="grid grid-cols-2 gap-3">
      <Slider label={`${label} mín.`} value={state.cut.boxMin[axis]} min={0} max={state.cut.boxMax[axis] - 0.05} step={0.01} onChange={(v) => setAxis("boxMin", v)} />
      <Slider label={`${label} máx.`} value={state.cut.boxMax[axis]} min={state.cut.boxMin[axis] + 0.05} max={1} step={0.01} onChange={(v) => setAxis("boxMax", v)} />
    </div>
  );
};

export const CutPanel = ({ state, patch, onSweep, sweeping, onCenterLesion }: { state: StudioState; patch: Patch; onSweep: () => void; sweeping: boolean; onCenterLesion: () => void }) => {
  const { cut } = state;
  const setCut = (next: Partial<StudioState["cut"]>) => patch({ cut: { ...cut, ...next } });
  const active = CUTS.find((c) => c.value === cut.mode);

  return (
    <div className="space-y-5">
      <PanelSection title="Tipo de corte">
        <div className="grid grid-cols-3 gap-1.5">
          {CUTS.map((c) => {
            const on = c.value === cut.mode;
            return (
              <button
                key={c.value}
                type="button"
                aria-pressed={on}
                onClick={() => setCut({ mode: c.value })}
                className={cn(
                  "relative flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-3 text-[11px] outline-none transition-[border-color,color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
                  on ? "border-signal/60 text-signal" : "border-line text-bone-300 hover:border-white/20 hover:text-bone-50",
                )}
              >
                {on && <motion.span layoutId="cut-active" className="absolute inset-0 -z-10 rounded-2xl bg-signal/10" transition={{ type: "spring", stiffness: 500, damping: 38 }} />}
                {c.icon}
                {c.label}
              </button>
            );
          })}
        </div>
        <p className="text-xs leading-relaxed text-bone-400">{active?.hint}</p>
        {cut.mode !== "nenhum" && cut.mode !== "ortogonal" && (
          <Toggle label="Tampa no corte" hint="pinta o tecido na face cortada" checked={cut.cap} onChange={(capValue) => setCut({ cap: capValue })} />
        )}
      </PanelSection>

      {cut.mode === "obliquo" && (
        <PanelSection title="Plano oblíquo">
          <Slider label="Azimute" value={cut.plane.azimuth} min={-180} max={180} step={1} decimals={0} unit="°" accent="#8ef0c8" onChange={(azimuth) => setCut({ plane: { ...cut.plane, azimuth } })} />
          <Slider label="Elevação" value={cut.plane.elevation} min={-90} max={90} step={1} decimals={0} unit="°" accent="#8ef0c8" onChange={(elevation) => setCut({ plane: { ...cut.plane, elevation } })} />
          <Slider label="Deslocamento" value={cut.plane.offset} min={-0.7} max={0.7} step={0.005} accent="#8ef0c8" onChange={(offset) => setCut({ plane: { ...cut.plane, offset } })} />
        </PanelSection>
      )}

      {cut.mode === "caixa" && (
        <PanelSection title="Caixa (ROI)">
          <RangePair label="x" axis={0} state={state} patch={patch} />
          <RangePair label="y" axis={1} state={state} patch={patch} />
          <RangePair label="z" axis={2} state={state} patch={patch} />
        </PanelSection>
      )}

      {cut.mode === "esfera" && (
        <PanelSection title="Esfera">
          <Slider label="Raio" value={cut.sphereRadius} min={0.03} max={0.6} step={0.005} onChange={(sphereRadius) => setCut({ sphereRadius })} />
          <p className="text-[11px] text-bone-500">O centro é a mira: clique nos cortes 2D para movê-la. Nas malhas, a esfera não recorta (só planos).</p>
        </PanelSection>
      )}

      {cut.mode === "octante" && (
        <PanelSection title="Octante">
          <div className="grid grid-cols-3 gap-2">
            {(["x", "y", "z"] as const).map((axis, i) => (
              <button
                key={axis}
                type="button"
                onClick={() => {
                  const flip = [...cut.octantFlip] as Vec3;
                  flip[i] = -flip[i];
                  setCut({ octantFlip: flip });
                }}
                className="rounded-full border border-line py-1.5 font-mono text-xs text-bone-200 outline-none transition-[border-color,transform] hover:border-white/20 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70"
              >
                {axis} {cut.octantFlip[i] > 0 ? "+" : "−"}
              </button>
            ))}
          </div>
          <p className="text-[11px] text-bone-500">Escolhe qual dos 8 octantes sai. O vértice do corte é a mira.</p>
        </PanelSection>
      )}

      <PanelSection title="Mira e fatias">
        <Slider label="Axial (z)" value={state.slices.axial} min={0} max={1} step={0.005} accent="#338ced" onChange={(axial) => patch({ slices: { ...state.slices, axial } })} />
        <Slider label="Coronal (y)" value={state.slices.coronal} min={0} max={1} step={0.005} accent="#0aac23" onChange={(coronal) => patch({ slices: { ...state.slices, coronal } })} />
        <Slider label="Sagital (x)" value={state.slices.sagittal} min={0} max={1} step={0.005} accent="#eb6263" onChange={(sagittal) => patch({ slices: { ...state.slices, sagittal } })} />
        <Toggle label="Mostrar fatias no 3D" checked={state.showSlices} onChange={(showSlices) => patch({ showSlices })} />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={onCenterLesion} className="rounded-full border border-line px-3.5 py-1.5 text-xs text-bone-200 outline-none transition-[border-color,transform] hover:border-white/20 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70">
            Mira no centro da lesão
          </button>
          <button
            type="button"
            onClick={onSweep}
            aria-pressed={sweeping}
            className={cn(
              "rounded-full border px-3.5 py-1.5 text-xs outline-none transition-[border-color,color,transform] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
              sweeping ? "border-signal/60 text-signal" : "border-line text-bone-200 hover:border-white/20",
            )}
          >
            {sweeping ? "Parar varredura" : "Varredura axial animada"}
          </button>
        </div>
      </PanelSection>
    </div>
  );
};

/* ================================================================ Filtros */

type FilterPanelProps = {
  choice: FilterChoice;
  onChoice: (choice: FilterChoice) => void;
  notebookFilters: { id: string; nome: string; grupo: string; descricao: string }[];
  status: { busy: boolean; progress: number; ms: number | null; note?: string; error?: string };
};

export const FilterPanel = ({ choice, onChoice, notebookFilters, status }: FilterPanelProps) => {
  const groups = useMemo(() => Object.entries(Object.groupBy(BROWSER_FILTERS, (f) => f.grupo)), []);
  const current = choice.kind === "browser" ? BROWSER_FILTERS.find((f) => f.id === choice.id) : undefined;

  return (
    <div className="space-y-5">
      <PanelSection
        title="Filtros no navegador"
        aside={
          status.busy ? (
            <Badge>calculando {Math.round(status.progress * 100)}%</Badge>
          ) : status.ms !== null && status.ms > 0 ? (
            <Badge tone="signal">{formatNumber(status.ms / 1000, 2)} s</Badge>
          ) : null
        }
      >
        <div className="relative h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <motion.div className="absolute inset-y-0 left-0 rounded-full bg-signal" animate={{ width: status.busy ? `${Math.max(6, status.progress * 100)}%` : "100%", opacity: status.busy ? 1 : 0.25 }} transition={{ type: "spring", stiffness: 120, damping: 20 }} />
        </div>
        {groups.map(([group, filters]) => (
          <div key={group}>
            <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-bone-500">{group}</p>
            <div className="flex flex-wrap gap-1.5">
              {filters?.map((f) => {
                const on = choice.kind === "browser" && choice.id === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    aria-pressed={on}
                    title={f.descricao}
                    onClick={() => onChoice({ kind: "browser", id: f.id, params: defaultParams(f) })}
                    className={cn(
                      "rounded-full border px-3 py-1 text-xs outline-none transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
                      on ? "border-signal/60 bg-signal/15 text-signal" : "border-line bg-white/[0.03] text-bone-300 hover:border-white/20 hover:text-bone-50",
                    )}
                  >
                    {f.nome}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
        {current && current.params.length > 0 && choice.kind === "browser" && (
          <div className="space-y-3 rounded-2xl border border-line bg-white/[0.02] p-3.5">
            <p className="text-xs text-bone-400">{current.descricao}</p>
            {current.params.map((p) => (
              <Slider
                key={p.key}
                label={p.label}
                value={choice.params[p.key] ?? p.value}
                min={p.min}
                max={p.max}
                step={p.step}
                decimals={p.decimals ?? 2}
                unit={p.unit}
                onChange={(v) => onChoice({ ...choice, params: { ...choice.params, [p.key]: v } })}
              />
            ))}
          </div>
        )}
        {status.note && <p className="font-mono text-[11px] text-bone-400">{status.note}</p>}
        {status.error && <p className="rounded-2xl border border-coral/30 bg-coral/10 p-3 text-xs text-coral">{status.error}</p>}
      </PanelSection>

      {notebookFilters.length > 0 && (
        <PanelSection title="Pré-calculados no notebook" aside={<Badge>Python</Badge>}>
          <div className="flex flex-wrap gap-1.5">
            {notebookFilters.map((f) => {
              const on = choice.kind === "notebook" && choice.id === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  aria-pressed={on}
                  title={f.descricao}
                  onClick={() => onChoice({ kind: "notebook", id: f.id })}
                  className={cn(
                    "rounded-full border px-3 py-1 text-xs outline-none transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
                    on ? "border-signal/60 bg-signal/15 text-signal" : "border-line bg-white/[0.03] text-bone-300 hover:border-white/20 hover:text-bone-50",
                  )}
                >
                  {f.nome}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-bone-500">N4 (SimpleITK), NLM, CLAHE 3D, Canny e o mapa de divergência só existem para o caso exportado pelo notebook.</p>
        </PanelSection>
      )}
    </div>
  );
};

/* ================================================================ Render */

export const RenderPanel = ({ state, patch, colormaps, histogram }: { state: StudioState; patch: Patch; colormaps: Record<string, number[][]>; histogram: number[] }) => {
  const max = Math.max(...histogram, 1);
  const lo = state.windowCenter - state.windowWidth / 2;
  const hi = state.windowCenter + state.windowWidth / 2;
  return (
    <div className="space-y-5">
      <PanelSection title="Modo de renderização">
        <Segmented
          label="Modo"
          layoutId="studio-render"
          size="sm"
          value={state.renderMode}
          onChange={(renderMode) => patch({ renderMode })}
          options={[
            { value: "dvr", label: "Volume", title: "Composição de opacidade (DVR)" },
            { value: "mip", label: "MIP", title: "Projeção de intensidade máxima" },
            { value: "iso", label: "Superfície", title: "Isosuperfície iluminada" },
            { value: "malha", label: "Malhas", title: "Modelo 3D do tumor (marching cubes)" },
          ]}
        />
        {state.renderMode === "iso" && <Slider label="Nível da isosuperfície" value={state.isoLevel} min={0.02} max={0.98} onChange={(isoLevel) => patch({ isoLevel })} />}
        {(state.renderMode === "dvr" || state.renderMode === "mip") && (
          <>
            <Slider label="Opacidade" value={state.opacity} min={0.02} max={1} onChange={(opacity) => patch({ opacity })} />
            <Slider label="Limiar" value={state.threshold} min={0} max={0.9} onChange={(threshold) => patch({ threshold })} />
          </>
        )}
        <Toggle label="Giro automático" checked={state.autoRotate} onChange={(autoRotate) => patch({ autoRotate })} />
      </PanelSection>

      <PanelSection title="Janela (windowing)">
        {/* histograma do volume filtrado, com a janela destacada */}
        <div className="flex h-16 items-end gap-px" aria-hidden>
          {histogram.map((h, i) => {
            const x = (i + 0.5) / histogram.length;
            return <span key={i} className={cn("flex-1 rounded-t-[2px]", x >= lo && x <= hi ? "bg-[#338ced]" : "bg-white/10")} style={{ height: `${Math.max(2, Math.sqrt(h / max) * 100)}%` }} />;
          })}
        </div>
        <Slider label="Centro" value={state.windowCenter} min={0} max={1} onChange={(windowCenter) => patch({ windowCenter })} />
        <Slider label="Largura" value={state.windowWidth} min={0.05} max={1.5} onChange={(windowWidth) => patch({ windowWidth })} />
      </PanelSection>

      <PanelSection title="Pseudo-cor">
        <div className="grid grid-cols-3 gap-1.5">
          {Object.entries(colormaps).map(([id, lut]) => (
            <button
              key={id}
              type="button"
              aria-pressed={id === state.colormap}
              onClick={() => patch({ colormap: id })}
              className={cn(
                "rounded-2xl border p-1.5 text-left outline-none transition-[border-color,transform] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
                id === state.colormap ? "border-signal/60" : "border-line hover:border-white/20",
              )}
            >
              <span className="block h-3 rounded-full" style={{ background: lutToCss(lut) }} />
              <span className="mt-1 flex items-center justify-between px-1 font-mono text-[11px] text-bone-300">
                {id}
                {id === "jet" && <AlertTriangle size={11} className="text-coral" />}
              </span>
            </button>
          ))}
        </div>
        {state.colormap === "jet" && <p className="text-[11px] text-coral">jet: luminância não monotônica, cria bordas falsas.</p>}
      </PanelSection>
    </div>
  );
};

/* ================================================================ Tumor */

const LABELS = [
  { key: "edema", nome: "Edema", cor: "#f5b544", code: 4 },
  { key: "realcante", nome: "Tumor realçante", cor: "#ff6259", code: 5 },
  { key: "necrose", nome: "Necrose", cor: "#9887ef", code: 6 },
] as const;

export const TumorPanel = ({ state, patch, volume, meshes }: { state: StudioState; patch: Patch; volume: StudioVolume | null; meshes: MeshData[] }) => {
  const volumes = useMemo(() => {
    if (!volume?.labels) return null;
    const voxelMl = volume.spacing.reduce((a, b) => a * b, 1) / 1000;
    const counts = new Map<number, number>();
    volume.labels.forEach((l) => l >= 4 && counts.set(l, (counts.get(l) ?? 0) + 1));
    return Object.fromEntries(LABELS.map((l) => [l.key, (counts.get(l.code) ?? 0) * voxelMl]));
  }, [volume]);
  const total = volumes ? Object.values(volumes).reduce((a, b) => a + b, 0) : 0;

  if (!volume?.labels) {
    return (
      <div className="space-y-3 text-sm text-bone-400">
        <p>Este volume não tem segmentação.</p>
        <p className="text-xs">Na aba <strong className="text-bone-200">Dados</strong>, abra um NIfTI de segmentação (ex.: <code className="font-mono">*_seg.nii</code> do BraTS) para ver as sub-regiões.</p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PanelSection title="Exibição">
        <Segmented
          label="Rótulos"
          layoutId="studio-labels"
          size="sm"
          value={state.labelMode}
          onChange={(labelMode) => patch({ labelMode })}
          options={[
            { value: "off", label: "Desligado" },
            { value: "tint", label: "Tingir" },
            { value: "only", label: "Só tumor" },
          ]}
        />
        <div className="space-y-1">
          {LABELS.map((l) => {
            const on = state.labelOn[l.key];
            const ml = volumes?.[l.key] ?? 0;
            return (
              <button
                key={l.key}
                type="button"
                aria-pressed={on}
                onClick={() => patch({ labelOn: { ...state.labelOn, [l.key]: !on } })}
                className={cn(
                  "flex w-full items-center gap-3 rounded-2xl px-2.5 py-2 text-left outline-none transition-[background-color,opacity] focus-visible:ring-2 focus-visible:ring-signal/70",
                  on ? "bg-white/[0.04]" : "opacity-45 hover:opacity-70",
                )}
              >
                <span className="size-3 rounded-full" style={{ background: on ? l.cor : "transparent", boxShadow: `inset 0 0 0 1.5px ${l.cor}` }} />
                <span className="flex-1 text-[13px] text-bone-100">{l.nome}</span>
                <span className="font-mono text-xs tabular-nums text-bone-300">{formatNumber(ml, 1)} mL</span>
              </button>
            );
          })}
        </div>
        <div className="flex items-baseline justify-between border-t border-line pt-3">
          <span className="text-xs text-bone-400">Tumor inteiro</span>
          <span className="font-mono text-lg tabular-nums text-bone-50">{formatNumber(total, 1)} mL</span>
        </div>
        {/* barra empilhada com a proporção das sub-regiões */}
        <div className="flex h-2 gap-[2px] overflow-hidden rounded-full">
          {LABELS.map((l) => (
            <motion.span key={l.key} className="h-full" style={{ background: l.cor }} animate={{ flexGrow: (volumes?.[l.key] ?? 0) / (total || 1) }} />
          ))}
        </div>
      </PanelSection>

      {meshes.length > 0 && (
        <PanelSection title="Malhas 3D (marching cubes)" aside={<Badge>notebook</Badge>}>
          <Slider label="Opacidade das malhas" value={state.meshOpacity} min={0.1} max={1} onChange={(meshOpacity) => patch({ meshOpacity })} />
          <Toggle label="Mostrar contorno do cérebro" checked={state.showBrainMesh} onChange={(showBrainMesh) => patch({ showBrainMesh })} />
          <dl className="space-y-1 font-mono text-[11px]">
            {meshes.map((m) => (
              <div key={m.id} className="flex justify-between gap-2 text-bone-300">
                <dt>{m.nome}</dt>
                <dd className="tabular-nums">
                  {formatNumber(m.areaCm2, 0)} cm² · {formatNumber(m.indices.length / 3 / 1000, 1)} mil tri.
                </dd>
              </div>
            ))}
          </dl>
          <button
            type="button"
            onClick={() => patch({ renderMode: "malha" })}
            className="inline-flex items-center gap-2 rounded-full bg-bone-50 px-4 py-2 text-xs font-semibold text-ink-950 outline-none transition-transform hover:scale-[1.03] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal"
          >
            <Scissors size={13} /> Ver modelo de malhas
          </button>
        </PanelSection>
      )}
    </div>
  );
};
