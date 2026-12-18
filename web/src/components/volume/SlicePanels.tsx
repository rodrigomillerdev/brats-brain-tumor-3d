import { useEffect, useMemo, useRef } from "react";
import type { MouseEvent } from "react";
import { LABEL_COLORS } from "../../lib/colormaps";
import { AXIS_COLORS, AXIS_LABELS, type SliceAxis, type ViewerSettings } from "./types";

type Props = {
  forma: [number, number, number];
  spacing: [number, number, number];
  volume: Uint8Array | null;
  labels: Uint8Array | null;
  lut: number[][];
  settings: ViewerSettings;
  onSlicesChange: (slices: ViewerSettings["slices"]) => void;
  className?: string;
};

type PanelGeometry = {
  width: number;
  height: number;
  /** índice no volume do pixel (col, row) do painel */
  index: (col: number, row: number) => number;
  /** eixos (do volume) mapeados para col e row */
  colAxis: SliceAxis;
  rowAxis: SliceAxis;
  aspect: number;
};

const AXES: SliceAxis[] = ["axial", "coronal", "sagittal"];

export const SlicePanels = ({ forma, spacing, volume, labels, lut, settings, onSlicesChange, className = "grid grid-cols-3 gap-2 sm:gap-3" }: Props) => {
  const [nz, ny, nx] = forma;
  const [sz, sy, sx] = spacing;
  const { axial, coronal, sagittal } = settings.slices;
  const k = Math.round(axial * (nz - 1));
  const j = Math.round(coronal * (ny - 1));
  const i = Math.round(sagittal * (nx - 1));

  // Coronal e sagital são mostrados com o polo superior em cima (linha 0 = z máximo)
  const panels = useMemo<Record<SliceAxis, PanelGeometry>>(
    () => ({
      axial: { width: nx, height: ny, index: (c, r) => (k * ny + r) * nx + c, colAxis: "sagittal", rowAxis: "coronal", aspect: (nx * sx) / (ny * sy) },
      coronal: { width: nx, height: nz, index: (c, r) => ((nz - 1 - r) * ny + j) * nx + c, colAxis: "sagittal", rowAxis: "axial", aspect: (nx * sx) / (nz * sz) },
      sagittal: { width: ny, height: nz, index: (c, r) => ((nz - 1 - r) * ny + c) * nx + i, colAxis: "coronal", rowAxis: "axial", aspect: (ny * sy) / (nz * sz) },
    }),
    [i, j, k, nx, ny, nz, sx, sy, sz],
  );

  const handlePick = (axis: SliceAxis, event: MouseEvent<HTMLDivElement>) => {
    if (event.type === "pointermove" && event.buttons !== 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const u = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const v = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height));
    const { colAxis, rowAxis } = panels[axis];
    // Linhas com polo superior em cima precisam inverter v para virar fração de z
    const rowValue = rowAxis === "axial" ? 1 - v : v;
    onSlicesChange({ ...settings.slices, [colAxis]: u, [rowAxis]: rowValue });
  };

  return (
    <div className={className}>
      {AXES.map((axis) => (
        <Panel
          key={axis}
          axis={axis}
          geometry={panels[axis]}
          volume={volume}
          labels={labels}
          lut={lut}
          settings={settings}
          onPick={(e) => handlePick(axis, e)}
        />
      ))}
    </div>
  );
};

type PanelProps = {
  axis: SliceAxis;
  geometry: PanelGeometry;
  volume: Uint8Array | null;
  labels: Uint8Array | null;
  lut: number[][];
  settings: ViewerSettings;
  onPick: (event: MouseEvent<HTMLDivElement>) => void;
};

const Panel = ({ axis, geometry, volume, labels, lut, settings, onPick }: PanelProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { width, height, index, colAxis, rowAxis, aspect } = geometry;
  const { windowCenter, windowWidth, showLabels } = settings;

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || !volume) return;
    canvas.width = width;
    canvas.height = height;
    const image = context.createImageData(width, height);
    const low = windowCenter - windowWidth / 2;
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) {
        const source = index(c, r);
        const v = Math.min(1, Math.max(0, (volume[source] / 255 - low) / Math.max(windowWidth, 1e-3)));
        let [red, green, blue] = lut[Math.round(v * 255)];
        const label = showLabels && labels ? LABEL_COLORS[labels[source]] : undefined;
        if (label) {
          red = red * 0.55 + label[0] * 0.45;
          green = green * 0.55 + label[1] * 0.45;
          blue = blue * 0.55 + label[2] * 0.45;
        }
        const o = (r * width + c) * 4;
        image.data[o] = red;
        image.data[o + 1] = green;
        image.data[o + 2] = blue;
        image.data[o + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  }, [height, index, labels, lut, showLabels, volume, width, windowCenter, windowWidth]);

  const colFraction = settings.slices[colAxis];
  const rowFraction = rowAxis === "axial" ? 1 - settings.slices[rowAxis] : settings.slices[rowAxis];

  return (
    <figure className="group/panel min-w-0">
      <div
        role="slider"
        tabIndex={0}
        aria-label={`Corte ${AXIS_LABELS[axis]}: clique para mover os outros cortes`}
        aria-valuenow={Math.round(settings.slices[axis] * 100)}
        // No toque, só um toque curto (click) move a mira: arrastar o dedo rola a página.
        // No mouse, clicar e arrastar move a mira continuamente.
        onPointerDown={(event) => event.pointerType !== "touch" && onPick(event)}
        onPointerMove={(event) => event.pointerType !== "touch" && onPick(event)}
        onClick={onPick}
        className="relative cursor-crosshair touch-pan-y overflow-hidden rounded-2xl border border-line bg-black outline-none transition-[border-color,box-shadow] duration-200 hover:border-white/20 focus-visible:ring-2 focus-visible:ring-signal/70"
        style={{ aspectRatio: String(aspect) }}
      >
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
        <span className="pointer-events-none absolute inset-y-0 w-px opacity-80" style={{ left: `${colFraction * 100}%`, background: AXIS_COLORS[colAxis] }} />
        <span className="pointer-events-none absolute inset-x-0 h-px opacity-80" style={{ top: `${rowFraction * 100}%`, background: AXIS_COLORS[rowAxis] }} />
        {!volume && <div className="absolute inset-0 animate-pulse bg-white/5" />}
      </div>
      <figcaption className="mt-2 flex items-center justify-between gap-2 font-mono text-[11px] text-bone-400">
        <span className="flex items-center gap-1.5">
          <span className="size-2 rounded-full" style={{ background: AXIS_COLORS[axis] }} />
          {AXIS_LABELS[axis]}
        </span>
        <span className="tabular-nums">{Math.round(settings.slices[axis] * 100)}%</span>
      </figcaption>
    </figure>
  );
};
