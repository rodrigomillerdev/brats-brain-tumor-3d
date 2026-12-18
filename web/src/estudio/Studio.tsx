import { LogoMark } from "../components/brand/Logo";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowLeft, Box, Camera, Circle, Crosshair, Database, Eye, Layers, Maximize2, Palette, Scissors, Slice, SquareDashed, Triangle, Upload, Wand2,
} from "lucide-react";
import { gsap } from "../lib/motion";
import { cn } from "../lib/cn";
import { FALLBACK_COLORMAPS } from "../lib/colormaps";
import { loadVolume } from "../lib/volume";
import { Badge } from "../components/ui";
import { SlicePanels } from "../components/volume/SlicePanels";
import { DEFAULT_SETTINGS } from "../components/volume/types";
import { StudioRenderer } from "./render/StudioRenderer";
import { loadNotebookCase, type NotebookBundle } from "./loaders/notebook";
import { loadNiftiLabels, loadNiftiVolume } from "./loaders/nifti";
import { loadDicomSeries } from "./loaders/dicom";
import { lesionCenter } from "./loaders/prepare";
import { useFilter, type FilterChoice } from "./filters/useFilter";
import { CutPanel, DataPanel, FilterPanel, RenderPanel, TumorPanel } from "./panels";
import { DEFAULT_STATE, type CameraPreset, type CutMode, type MeshData, type StudioState, type StudioVolume } from "./types";

type Tab = "dados" | "cortes" | "filtros" | "render" | "tumor";
const TABS: { id: Tab; label: string; icon: ReactNode }[] = [
  { id: "dados", label: "Dados", icon: <Database size={15} /> },
  { id: "cortes", label: "Cortes", icon: <Scissors size={15} /> },
  { id: "filtros", label: "Filtros", icon: <Wand2 size={15} /> },
  { id: "render", label: "Render", icon: <Palette size={15} /> },
  { id: "tumor", label: "Tumor", icon: <Eye size={15} /> },
];

const QUICK_CUTS: { mode: CutMode; icon: ReactNode; label: string }[] = [
  { mode: "nenhum", icon: <Box size={15} />, label: "Sem corte" },
  { mode: "ortogonal", icon: <Layers size={15} />, label: "Ortogonal" },
  { mode: "obliquo", icon: <Slice size={15} />, label: "Oblíquo" },
  { mode: "caixa", icon: <SquareDashed size={15} />, label: "Caixa" },
  { mode: "esfera", icon: <Circle size={15} />, label: "Keyhole" },
  { mode: "octante", icon: <Triangle size={15} />, label: "Octante" },
];

const PRESETS: { id: CameraPreset; label: string }[] = [
  { id: "perspectiva", label: "3/4" },
  { id: "superior", label: "Superior" },
  { id: "anterior", label: "Anterior" },
  { id: "lateral", label: "Lateral" },
  { id: "lesao", label: "Lesão" },
];

const ORIGINAL: FilterChoice = { kind: "browser", id: "original", params: {} };

/** Lê arquivos e pastas soltos na janela (pastas DICOM inteiras inclusive). */
const filesFromDrop = async (event: DragEvent): Promise<File[]> => {
  const readEntry = async (entry: FileSystemEntry): Promise<File[]> => {
    if (entry.isFile) return [await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))];
    if (!entry.isDirectory) return [];
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    const all: File[] = [];
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) all.push(...(await readEntry(child)));
    }
    return all;
  };
  const entries = Array.from(event.dataTransfer.items)
    .map((item) => item.webkitGetAsEntry())
    .filter((e): e is FileSystemEntry => e !== null);
  if (!entries.length) return Array.from(event.dataTransfer.files);
  return (await Promise.all(entries.map(readEntry))).flat();
};

export const Studio = () => {
  const hostRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<StudioRenderer | null>(null);
  const sweepRef = useRef<gsap.core.Tween | null>(null);
  const [bundle, setBundle] = useState<NotebookBundle | null>(null);
  const [volume, setVolume] = useState<StudioVolume | null>(null);
  const [meshes, setMeshes] = useState<MeshData[]>([]);
  const [state, setState] = useState<StudioState>(DEFAULT_STATE);
  const [choice, setChoice] = useState<FilterChoice>(ORIGINAL);
  const [tab, setTab] = useState<Tab>("cortes");
  const [loading, setLoading] = useState<string | null>("Carregando o caso do notebook…");
  const [toast, setToast] = useState<{ tone: "ok" | "erro"; text: string } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sweeping, setSweeping] = useState(false);
  const [webgl2] = useState(() => Boolean(document.createElement("canvas").getContext("webgl2")));

  const patch = useCallback((next: Partial<StudioState>) => setState((s) => ({ ...s, ...next })), []);
  const notify = useCallback((tone: "ok" | "erro", text: string) => setToast({ tone, text }), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /** Adota um volume novo: reseta filtro, centraliza a mira na lesão e ajusta o modo. */
  const adopt = useCallback((next: StudioVolume, nextMeshes: MeshData[]) => {
    sweepRef.current?.kill();
    setSweeping(false);
    setVolume(next);
    setMeshes(nextMeshes);
    setChoice(ORIGINAL);
    setState((s) => ({
      ...s,
      slices: { axial: next.center[0], coronal: next.center[1], sagittal: next.center[2] },
      labelMode: next.labels ? "tint" : "off",
      renderMode: s.renderMode === "malha" && !nextMeshes.length ? "dvr" : s.renderMode,
    }));
  }, []);

  const openNotebook = useCallback(async () => {
    setLoading("Carregando o caso do notebook…");
    try {
      const b = bundle ?? (await loadNotebookCase());
      setBundle(b);
      adopt(b.volume, b.meshes);
    } catch (e) {
      notify("erro", `Falha ao carregar o notebook: ${(e as Error).message}`);
    } finally {
      setLoading(null);
    }
  }, [adopt, bundle, notify]);

  /* ---------- renderizador: criado uma vez ---------- */
  useEffect(() => {
    if (!hostRef.current || !webgl2) return;
    const renderer = new StudioRenderer(hostRef.current);
    rendererRef.current = renderer;
    if (import.meta.env.DEV) Object.assign(window, { __studio: renderer });
    renderer.intro();
    return () => {
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [webgl2]);

  useEffect(() => {
    void openNotebook();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------- filtro ativo ---------- */
  const loadNotebookFilter = useCallback((id: string) => (bundle ? loadVolume(bundle.manifest, id) : Promise.reject(new Error("sem notebook"))), [bundle]);
  const filtered = useFilter(volume, choice, loadNotebookFilter);
  const displayData = filtered.data ?? volume?.data ?? null;

  /* ---------- sincronização com o renderizador ---------- */
  useEffect(() => {
    const r = rendererRef.current;
    if (!r || !volume) return;
    r.setVolume(volume);
    r.setMeshes(meshes);
    r.apply(state);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, meshes]);

  useEffect(() => {
    if (displayData) rendererRef.current?.setData(displayData);
  }, [displayData]);

  useEffect(() => {
    rendererRef.current?.apply(state);
  }, [state]);

  const colormaps = bundle?.manifest.colormaps ?? FALLBACK_COLORMAPS;
  const lut = colormaps[state.colormap] ?? colormaps.gray;
  useEffect(() => {
    rendererRef.current?.setLut(lut);
  }, [lut]);

  const previousCut = useRef(state.cut.mode);
  useEffect(() => {
    if (previousCut.current !== state.cut.mode) rendererRef.current?.revealCut(state);
    previousCut.current = state.cut.mode;
  }, [state]);

  /* ---------- abrir arquivos ---------- */
  const openNifti = useCallback(
    async (files: File[]) => {
      const nii = files.filter((f) => /\.nii(\.gz)?$/i.test(f.name));
      if (!nii.length) return notify("erro", "Nenhum arquivo .nii ou .nii.gz encontrado.");
      const seg = nii.find((f) => /seg|label|mask/i.test(f.name));
      const main = nii.find((f) => f !== seg && /flair/i.test(f.name)) ?? nii.find((f) => f !== seg) ?? nii[0];
      setLoading(`Lendo ${main.name}…`);
      try {
        const v = await loadNiftiVolume(main, seg && seg !== main ? seg : undefined);
        adopt(v, []);
        notify("ok", `${main.name} carregado${v.labels ? " com segmentação" : ""}.`);
      } catch (e) {
        notify("erro", (e as Error).message);
      } finally {
        setLoading(null);
      }
    },
    [adopt, notify],
  );

  const openDicom = useCallback(
    async (files: File[]) => {
      setLoading("Lendo série DICOM…");
      try {
        const v = await loadDicomSeries(files, (p) => setLoading(`Lendo série DICOM… ${Math.round(p * 100)}%`));
        adopt(v, []);
        notify("ok", `Série DICOM: ${v.info.find(([k]) => k === "cortes lidos")?.[1]}.`);
      } catch (e) {
        notify("erro", (e as Error).message);
      } finally {
        setLoading(null);
      }
    },
    [adopt, notify],
  );

  const openSeg = useCallback(
    async (file: File) => {
      if (!volume) return;
      setLoading(`Lendo segmentação ${file.name}…`);
      try {
        const labels = await loadNiftiLabels(file, volume);
        const next = { ...volume, labels, center: lesionCenter(labels, volume.forma), info: [...volume.info.filter(([k]) => k !== "segmentação"), ["segmentação", file.name] as [string, string]] };
        adopt(next, []);
        setTab("tumor");
        notify("ok", "Segmentação aplicada.");
      } catch (e) {
        notify("erro", (e as Error).message);
      } finally {
        setLoading(null);
      }
    },
    [adopt, notify, volume],
  );

  const onDrop = async (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const files = await filesFromDrop(event);
    if (!files.length) return;
    if (files.some((f) => /\.nii(\.gz)?$/i.test(f.name))) void openNifti(files);
    else void openDicom(files);
  };

  /* ---------- ações ---------- */
  const flyTo = (preset: CameraPreset) => rendererRef.current?.flyTo(preset, volume?.center);

  const centerLesion = () => {
    if (!volume) return;
    gsap.to(
      { ...state.slices },
      {
        axial: volume.center[0],
        coronal: volume.center[1],
        sagittal: volume.center[2],
        duration: 0.8,
        ease: "expo.inOut",
        onUpdate() {
          const t = this.targets()[0] as StudioState["slices"];
          patch({ slices: { ...t } });
        },
      },
    );
    flyTo("lesao");
  };

  const toggleSweep = () => {
    if (sweepRef.current) {
      sweepRef.current.kill();
      sweepRef.current = null;
      setSweeping(false);
      return;
    }
    const proxy = { axial: state.slices.axial };
    setSweeping(true);
    patch({ showSlices: true });
    sweepRef.current = gsap.fromTo(proxy, { axial: 0.05 }, {
      axial: 0.95,
      duration: 4,
      ease: "sine.inOut",
      yoyo: true,
      repeat: -1,
      onUpdate: () => setState((s) => ({ ...s, slices: { ...s.slices, axial: proxy.axial } })),
    });
  };

  const screenshot = () => {
    const url = rendererRef.current?.screenshot();
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = `estudio3d-${volume?.source ?? "volume"}-${Date.now()}.png`;
    a.click();
  };

  /* ---------- derivados ---------- */
  const histogram = useMemo(() => {
    const h = new Array(48).fill(0);
    if (!displayData) return h;
    for (let i = 0; i < displayData.length; i += 3) if (displayData[i]) h[Math.min(47, Math.floor((displayData[i] / 256) * 48))]++;
    return h;
  }, [displayData]);

  const sliceSettings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, windowCenter: state.windowCenter, windowWidth: state.windowWidth, showLabels: state.labelMode !== "off", slices: state.slices }),
    [state.labelMode, state.slices, state.windowCenter, state.windowWidth],
  );
  const notebookFilters = volume && bundle && (volume.source === "notebook" || volume.source === "fallback") ? bundle.manifest.volumes : [];

  return (
    <div
      className="flex min-h-dvh flex-col bg-ink-950 text-bone-100 lg:h-dvh"
      onDragEnter={(e) => (e.preventDefault(), setDragging(true))}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
    >
      {/* ---------------- barra superior ---------------- */}
      <header className="flex items-center gap-3 border-b border-line px-4 py-3 sm:px-5">
        <a href="./" className="grid size-9 place-items-center rounded-full border border-line text-bone-300 outline-none transition-[border-color,color,transform] hover:border-white/20 hover:text-bone-50 active:scale-[0.95] focus-visible:ring-2 focus-visible:ring-signal/70" aria-label="Voltar ao site do BraTS Project">
          <ArrowLeft size={16} />
        </a>
        <LogoMark className="hidden size-7 shrink-0 text-signal sm:block" />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-[15px] font-semibold tracking-tight">
            Laboratório 3D <span className="text-bone-500">· RM de tumor cerebral</span>
          </h1>
          <p className="truncate font-mono text-[11px] text-bone-500">{volume?.name ?? "—"}</p>
        </div>
        <div className="hidden items-center gap-2 sm:flex">
          {volume && <Badge tone={volume.source === "fallback" ? "warn" : "signal"}>{volume.forma.slice().reverse().join("×")}</Badge>}
          <button type="button" onClick={() => setTab("dados")} className="inline-flex items-center gap-2 rounded-full border border-line px-3.5 py-2 text-xs text-bone-200 outline-none transition-[border-color,transform] hover:border-white/20 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70">
            <Upload size={14} /> Abrir NIfTI / DICOM
          </button>
        </div>
        <button type="button" onClick={screenshot} className="grid size-9 place-items-center rounded-full border border-line text-bone-300 outline-none transition-[border-color,color,transform] hover:border-white/20 hover:text-bone-50 active:scale-[0.95] focus-visible:ring-2 focus-visible:ring-signal/70" aria-label="Salvar imagem PNG" title="Salvar imagem PNG">
          <Camera size={16} />
        </button>
        <button type="button" onClick={() => document.documentElement.requestFullscreen?.()} className="hidden size-9 place-items-center rounded-full border border-line text-bone-300 outline-none transition-[border-color,color,transform] hover:border-white/20 hover:text-bone-50 active:scale-[0.95] focus-visible:ring-2 focus-visible:ring-signal/70 sm:grid" aria-label="Tela cheia" title="Tela cheia">
          <Maximize2 size={16} />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* ---------------- painel lateral ---------------- */}
        <aside className="order-2 flex min-h-0 flex-col border-line lg:order-1 lg:w-[23rem] lg:border-r">
          <nav className="flex gap-1 overflow-x-auto border-b border-line p-2" role="tablist" aria-label="Painéis do Estúdio">
            {TABS.map((t) => {
              const active = t.id === tab;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "relative flex flex-1 flex-col items-center gap-1 rounded-2xl px-2 py-2 text-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-signal/70",
                    active ? "text-ink-950" : "text-bone-400 hover:text-bone-100",
                  )}
                >
                  {active && <motion.span layoutId="studio-tab" className="absolute inset-0 rounded-2xl bg-bone-50" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
                  <span className="relative z-10">{t.icon}</span>
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={tab} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} transition={{ duration: 0.18 }}>
                {tab === "dados" && <DataPanel volume={volume} loading={loading} onNifti={openNifti} onDicom={openDicom} onSeg={openSeg} onNotebook={openNotebook} />}
                {tab === "cortes" && <CutPanel state={state} patch={patch} onSweep={toggleSweep} sweeping={sweeping} onCenterLesion={centerLesion} />}
                {tab === "filtros" && <FilterPanel choice={choice} onChoice={setChoice} notebookFilters={notebookFilters} status={filtered} />}
                {tab === "render" && <RenderPanel state={state} patch={patch} colormaps={colormaps} histogram={histogram} />}
                {tab === "tumor" && <TumorPanel state={state} patch={patch} volume={volume} meshes={meshes} />}
              </motion.div>
            </AnimatePresence>
          </div>
        </aside>

        {/* ---------------- viewport 3D ---------------- */}
        <main className="relative order-1 h-[62vh] min-h-[22rem] flex-1 lg:order-2 lg:h-auto">
          <div ref={hostRef} className="absolute inset-0 cursor-grab touch-none active:cursor-grabbing [&>canvas]:h-full [&>canvas]:w-full" />
          {!webgl2 && <div className="absolute inset-0 grid place-items-center p-8 text-center text-sm text-bone-400">Este navegador não oferece WebGL2.</div>}

          {/* atalhos de corte */}
          <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center px-3">
            <div className="pointer-events-auto flex gap-1 rounded-full border border-line bg-ink-950/75 p-1 backdrop-blur-xl">
              {QUICK_CUTS.map((c) => {
                const on = c.mode === state.cut.mode;
                return (
                  <button
                    key={c.mode}
                    type="button"
                    title={c.label}
                    aria-label={`Corte: ${c.label}`}
                    aria-pressed={on}
                    onClick={() => patch({ cut: { ...state.cut, mode: c.mode } })}
                    className={cn("relative grid size-9 place-items-center rounded-full outline-none transition-[color,transform] active:scale-[0.92] focus-visible:ring-2 focus-visible:ring-signal/70", on ? "text-ink-950" : "text-bone-300 hover:text-bone-50")}
                  >
                    {on && <motion.span layoutId="quick-cut" className="absolute inset-0 rounded-full bg-signal" transition={{ type: "spring", stiffness: 500, damping: 36 }} />}
                    <span className="relative z-10">{c.icon}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* câmeras */}
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-1 rounded-full border border-line bg-ink-950/75 p-1 backdrop-blur-xl">
              {PRESETS.map((p) => (
                <button key={p.id} type="button" onClick={() => flyTo(p.id)} className="rounded-full px-3 py-1.5 text-xs text-bone-300 outline-none transition-[background-color,color,transform] hover:bg-white/[0.08] hover:text-bone-50 active:scale-[0.95] focus-visible:ring-2 focus-visible:ring-signal/70">
                  {p.id === "lesao" ? (
                    <span className="flex items-center gap-1">
                      <Crosshair size={12} /> {p.label}
                    </span>
                  ) : (
                    p.label
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* estado do filtro */}
          <AnimatePresence>
            {filtered.busy && (
              <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="absolute top-16 left-1/2 -translate-x-1/2 rounded-full border border-line bg-ink-950/85 px-4 py-2 font-mono text-[11px] text-bone-300 backdrop-blur">
                aplicando filtro… {Math.round(filtered.progress * 100)}%
              </motion.div>
            )}
          </AnimatePresence>

          {/* carregamento */}
          <AnimatePresence>
            {loading && (
              <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center bg-ink-950/60 backdrop-blur-sm">
                <div className="flex items-center gap-3 rounded-full border border-line bg-ink-900 px-5 py-3 font-mono text-xs text-bone-200">
                  <span className="size-2 animate-pulse rounded-full bg-signal" />
                  {loading}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </main>

        {/* ---------------- cortes 2D ---------------- */}
        <aside className="order-3 border-line p-4 lg:w-[17rem] lg:overflow-y-auto lg:border-l xl:w-[19rem]">
          <p className="mb-3 font-mono text-[10px] uppercase tracking-[0.16em] text-bone-500">Cortes 2D · clique para mover a mira</p>
          {volume ? (
            <SlicePanels
              className="grid grid-cols-3 gap-3 lg:grid-cols-1"
              forma={volume.forma}
              spacing={volume.spacing}
              volume={displayData}
              labels={volume.labels}
              lut={lut}
              settings={sliceSettings}
              onSlicesChange={(slices) => patch({ slices })}
            />
          ) : (
            <div className="h-40 animate-pulse rounded-2xl bg-white/[0.04]" />
          )}
        </aside>
      </div>

      {/* ---------------- arrastar e soltar ---------------- */}
      <AnimatePresence>
        {dragging && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onDragLeave={(e) => e.currentTarget === e.target && setDragging(false)}
            className="fixed inset-0 z-50 grid place-items-center bg-ink-950/80 p-6 backdrop-blur-md"
          >
            <motion.div initial={{ scale: 0.94 }} animate={{ scale: 1 }} className="pointer-events-none rounded-3xl border-2 border-dashed border-signal/60 px-10 py-12 text-center">
              <Upload className="mx-auto mb-4 text-signal" size={34} />
              <p className="text-lg font-semibold">Solte aqui</p>
              <p className="mt-1 text-sm text-bone-400">.nii / .nii.gz (com *_seg.nii junto) ou uma pasta / arquivos DICOM</p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ---------------- avisos ---------------- */}
      <AnimatePresence>
        {toast && (
          <motion.div
            role="status"
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16 }}
            className={cn(
              "fixed bottom-5 left-1/2 z-50 max-w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl",
              toast.tone === "ok" ? "border-signal/40 bg-ink-900/90 text-bone-100" : "border-coral/40 bg-ink-900/90 text-coral",
            )}
          >
            {toast.text}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
