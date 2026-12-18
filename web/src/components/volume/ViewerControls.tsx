import type { ReactNode } from "react";
import { AlertTriangle, Box, Crosshair, Layers, Palette, RotateCcw, ScanLine, SlidersHorizontal } from "lucide-react";
import type { LoadedManifest, VolumeGroup } from "../../lib/volume";
import { lutToCss } from "../../lib/colormaps";
import { cn } from "../../lib/cn";
import { Badge, Segmented, Slider, Toggle } from "../ui";
import { AXIS_COLORS, AXIS_LABELS, type SliceAxis, type ViewerSettings } from "./types";

type Props = {
  manifest: LoadedManifest;
  settings: ViewerSettings;
  onChange: (patch: Partial<ViewerSettings>) => void;
  onReset: () => void;
};

const GROUP_LABELS: Record<VolumeGroup, string> = {
  intensidade: "Intensidade",
  borda: "Borda",
  textura: "Textura",
  divergencia: "Divergência",
};

const Section = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <section className="space-y-3 border-t border-line pt-4 first:border-t-0 first:pt-0">
    <h3 className="flex items-center gap-2 text-[13px] font-semibold text-bone-100">
      <span className="text-bone-500">{icon}</span>
      {title}
    </h3>
    {children}
  </section>
);

export const ViewerControls = ({ manifest, settings, onChange, onReset }: Props) => {
  const groups = Object.entries(
    manifest.volumes.reduce<Record<string, LoadedManifest["volumes"]>>((acc, v) => {
      (acc[v.grupo] ??= []).push(v);
      return acc;
    }, {}),
  );
  const audit = new Map(manifest.auditoria_cores.map((a) => [a.mapa, a]));
  const colormapIds = Object.keys(manifest.colormaps);
  const selectedAudit = audit.get(settings.colormap);
  const perceptualRisk = settings.colormap === "jet" || (selectedAudit && !selectedAudit["perceptualmente monotônico"]);

  return (
    <div className="space-y-5">
      <Section icon={<Layers size={15} />} title="Filtro">
        <div className="space-y-3">
          {groups.map(([group, volumes]) => (
            <div key={group}>
              <p className="mb-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-bone-500">{GROUP_LABELS[group as VolumeGroup] ?? group}</p>
              <div className="flex flex-wrap gap-1.5">
                {volumes.map((v) => {
                  const active = v.id === settings.volumeId;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      aria-pressed={active}
                      title={v.descricao}
                      onClick={() => onChange({ volumeId: v.id })}
                      className={cn(
                        "rounded-full border px-3 py-1 text-xs outline-none transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
                        active ? "border-signal/60 bg-signal/15 text-signal" : "border-line bg-white/[0.03] text-bone-300 hover:border-white/20 hover:text-bone-50",
                      )}
                    >
                      {v.nome}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section icon={<Palette size={15} />} title="Pseudo-cor">
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          {colormapIds.map((id) => {
            const active = id === settings.colormap;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => onChange({ colormap: id })}
                className={cn(
                  "group/cm rounded-2xl border p-1.5 text-left outline-none transition-[border-color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
                  active ? "border-signal/60" : "border-line hover:border-white/20",
                )}
              >
                <span className="block h-3 rounded-full" style={{ background: lutToCss(manifest.colormaps[id]) }} />
                <span className="mt-1 flex items-center justify-between px-1 font-mono text-[11px] text-bone-300">
                  {id}
                  {id === "jet" && <AlertTriangle size={11} className="text-coral" aria-label="viés perceptual" />}
                </span>
              </button>
            );
          })}
        </div>
        {perceptualRisk && (
          <p className="flex gap-2 rounded-2xl border border-coral/30 bg-coral/10 p-3 text-xs leading-relaxed text-coral">
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              <strong className="font-semibold">Viés perceptual:</strong> a luminância do jet sobe e desce
              {selectedAudit ? ` (${selectedAudit["inversões de L*"]} inversões de L*)` : ""}. Surgem bordas falsas nas trocas de matiz. Use para comparação, não para leitura.
            </span>
          </p>
        )}
      </Section>

      <Section icon={<SlidersHorizontal size={15} />} title="Janela e renderização">
        <Segmented
          label="Modo de renderização"
          layoutId="render-mode"
          size="sm"
          value={settings.mode}
          onChange={(mode) => onChange({ mode })}
          options={[
            { value: "dvr", label: "Volume (DVR)", title: "Composição de opacidade ao longo do raio" },
            { value: "mip", label: "MIP", title: "Projeção de intensidade máxima" },
          ]}
        />
        <Slider label="Centro da janela" value={settings.windowCenter} min={0} max={1} onChange={(windowCenter) => onChange({ windowCenter })} />
        <Slider label="Largura da janela" value={settings.windowWidth} min={0.05} max={1.5} onChange={(windowWidth) => onChange({ windowWidth })} />
        <Slider label="Opacidade" value={settings.opacity} min={0.02} max={1} onChange={(opacity) => onChange({ opacity })} />
        <Slider label="Limiar" value={settings.threshold} min={0} max={0.9} onChange={(threshold) => onChange({ threshold })} />
        <Toggle label="Mostrar volume" checked={settings.showVolume} onChange={(showVolume) => onChange({ showVolume })} />
        <Toggle label="Sobrepor rótulos da lesão" hint="edema · realçante · necrose" checked={settings.showLabels} onChange={(showLabels) => onChange({ showLabels })} />
      </Section>

      <Section icon={<ScanLine size={15} />} title="Cortes ortogonais">
        <Toggle label="Mostrar cortes no 3D" checked={settings.showSlices} onChange={(showSlices) => onChange({ showSlices })} />
        {(Object.keys(AXIS_LABELS) as SliceAxis[]).map((axis) => (
          <Slider
            key={axis}
            label={AXIS_LABELS[axis]}
            value={settings.slices[axis]}
            min={0}
            max={1}
            step={0.005}
            decimals={0}
            accent={AXIS_COLORS[axis]}
            onChange={(v) => onChange({ slices: { ...settings.slices, [axis]: v } })}
            unit=""
          />
        ))}
      </Section>

      <Section icon={<Box size={15} />} title="Plano oblíquo (clipping)">
        <Toggle label="Cortar o volume" hint="remove o semiespaço à frente do plano" checked={settings.clip.enabled} onChange={(enabled) => onChange({ clip: { ...settings.clip, enabled } })} />
        <div className={cn("space-y-3 transition-opacity duration-200", !settings.clip.enabled && "pointer-events-none opacity-40")}>
          <Slider label="Azimute" value={settings.clip.azimuth} min={-180} max={180} step={1} decimals={0} unit="°" accent={AXIS_COLORS.oblique} onChange={(azimuth) => onChange({ clip: { ...settings.clip, azimuth } })} />
          <Slider label="Elevação" value={settings.clip.elevation} min={-90} max={90} step={1} decimals={0} unit="°" accent={AXIS_COLORS.oblique} onChange={(elevation) => onChange({ clip: { ...settings.clip, elevation } })} />
          <Slider label="Deslocamento" value={settings.clip.offset} min={-0.6} max={0.6} step={0.005} accent={AXIS_COLORS.oblique} onChange={(offset) => onChange({ clip: { ...settings.clip, offset } })} />
        </div>
      </Section>

      <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
        <button
          type="button"
          onClick={onReset}
          className="inline-flex items-center gap-2 rounded-full border border-line bg-white/[0.04] px-4 py-2 text-[13px] text-bone-200 outline-none transition-[background-color,border-color,transform] duration-150 hover:border-white/20 hover:bg-white/[0.08] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70"
        >
          <RotateCcw size={14} /> Recentrar câmera
        </button>
        <button
          type="button"
          aria-pressed={settings.autoRotate}
          onClick={() => onChange({ autoRotate: !settings.autoRotate })}
          className={cn(
            "inline-flex items-center gap-2 rounded-full border px-4 py-2 text-[13px] outline-none transition-[background-color,border-color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
            settings.autoRotate ? "border-signal/50 bg-signal/15 text-signal" : "border-line bg-white/[0.04] text-bone-200 hover:border-white/20",
          )}
        >
          <Crosshair size={14} /> Giro automático
        </button>
        {manifest.origem === "navegador" && <Badge tone="warn">dados de fallback</Badge>}
      </div>
    </div>
  );
};
