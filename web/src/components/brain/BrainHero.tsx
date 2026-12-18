import { useEffect, useRef, useState } from "react";
import { motion } from "motion/react";
import { Hand } from "lucide-react";
import { loadMeshes, type MeshData } from "../../lib/meshes";
import type { LoadedManifest } from "../../lib/volume";
import { cn, formatNumber } from "../../lib/cn";
import { prefersReducedMotion } from "../../lib/motion";
import { BrainScene } from "./BrainScene";

type Props = { manifest: LoadedManifest | null; className?: string };

/**
 * Cérebro 3D interativo do topo: arraste para girar, passe o mouse para inclinar,
 * toque numa sub-região do tumor para isolá-la. A rolagem gira e afasta o modelo.
 */
export const BrainHero = ({ manifest, className }: Props) => {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<BrainScene | null>(null);
  const [regions, setRegions] = useState<MeshData[]>([]);
  // região fixada por clique/toque e região sob o mouse; o mouse tem prioridade enquanto está em cima
  const [pinned, setPinned] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const focus = hovered ?? pinned;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [interacted, setInteracted] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap || !manifest) return;
    const reduced = prefersReducedMotion();
    let scene: BrainScene;
    try {
      scene = new BrainScene(canvas, reduced);
    } catch {
      setFailed(true);
      return;
    }
    sceneRef.current = scene;
    let cancelled = false;

    const resize = () => scene.resize(wrap.clientWidth, wrap.clientHeight);
    const observer = new ResizeObserver(resize);
    observer.observe(wrap);
    resize();

    // anima só quando visível
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !reduced) scene.start();
      else scene.stop();
    });

    const onScroll = () => {
      const rect = wrap.getBoundingClientRect();
      scene.setScroll(-rect.top / Math.max(rect.height, 1));
      if (reduced) scene.renderOnce();
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    loadMeshes(manifest)
      .then((meshes) => {
        if (cancelled) return;
        if (!meshes.length) return setFailed(true);
        scene.setMeshes(meshes, manifest.spacing_mm, manifest.forma);
        setRegions(meshes.filter((m) => m.id !== "cerebro"));
        scene.renderOnce();
        visibility.observe(wrap);
        setReady(true);
      })
      .catch(() => setFailed(true));

    return () => {
      cancelled = true;
      observer.disconnect();
      visibility.disconnect();
      window.removeEventListener("scroll", onScroll);
      scene.dispose();
      sceneRef.current = null;
    };
  }, [manifest]);

  useEffect(() => {
    sceneRef.current?.focus(focus);
    if (prefersReducedMotion()) sceneRef.current?.renderOnce();
  }, [focus]);

  // inclinação segue o ponteiro na página inteira; o arrasto só no próprio canvas
  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      sceneRef.current?.pointerMove((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
      sceneRef.current?.pointerDrag(event.clientX);
    };
    const onUp = () => sceneRef.current?.pointerUp();
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  if (failed) return null;

  return (
    <div className={cn("relative", className)}>
      <div aria-hidden className="pointer-events-none absolute inset-[12%] rounded-full bg-[radial-gradient(closest-side,rgba(142,240,200,0.22),transparent)] blur-3xl" />
      <motion.div
        ref={wrapRef}
        initial={{ opacity: 0, scale: 0.92 }}
        animate={ready ? { opacity: 1, scale: 1 } : {}}
        transition={{ duration: 1.4, ease: [0.16, 1, 0.3, 1] }}
        className="relative size-full cursor-grab touch-pan-y active:cursor-grabbing"
        onPointerDown={(event) => {
          sceneRef.current?.pointerDown(event.clientX);
          setInteracted(true);
        }}
      >
        <canvas ref={canvasRef} role="img" aria-label="Cérebro 3D reconstruído da ressonância, com edema, tumor realçante e necrose" className="block size-full" />
      </motion.div>

      {ready && (
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, delay: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-1.5"
        >
          {regions.map((region) => {
            const active = focus === region.id;
            const isPinned = pinned === region.id;
            return (
              <button
                key={region.id}
                type="button"
                aria-pressed={isPinned}
                onClick={() => setPinned(isPinned ? null : region.id)}
                onPointerEnter={(event) => event.pointerType === "mouse" && setHovered(region.id)}
                onPointerLeave={() => setHovered(null)}
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs backdrop-blur-md outline-none transition-[background-color,border-color,color,transform] duration-200 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-signal",
                  active ? "border-white/25 bg-white/10 text-bone-50" : "border-line bg-ink-950/60 text-bone-300 hover:text-bone-50",
                )}
              >
                <span className="size-2 rounded-full" style={{ background: region.cor, boxShadow: active ? `0 0 10px ${region.cor}` : undefined }} />
                {region.nome}
                <span className="font-mono tabular-nums text-bone-500">{formatNumber(region.volumeMl, 1)} mL</span>
              </button>
            );
          })}
        </motion.div>
      )}

      {ready && !interacted && (
        <motion.p
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.6 }}
          className="pointer-events-none absolute top-6 left-1/2 hidden -translate-x-1/2 items-center gap-1.5 rounded-full border border-line bg-ink-950/60 px-3 py-1.5 text-[11px] text-bone-400 backdrop-blur-md sm:inline-flex"
        >
          <Hand size={13} /> arraste para girar
        </motion.p>
      )}
    </div>
  );
};
