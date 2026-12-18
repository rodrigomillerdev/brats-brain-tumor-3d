export type RenderMode = "mip" | "dvr";

export type SliceAxis = "axial" | "coronal" | "sagittal";

export type ViewerSettings = {
  volumeId: string;
  colormap: string;
  windowCenter: number;
  windowWidth: number;
  opacity: number;
  threshold: number;
  mode: RenderMode;
  showVolume: boolean;
  showSlices: boolean;
  slices: Record<SliceAxis, number>;
  clip: { enabled: boolean; azimuth: number; elevation: number; offset: number };
  showLabels: boolean;
  autoRotate: boolean;
};

export const DEFAULT_SETTINGS: ViewerSettings = {
  volumeId: "clahe",
  colormap: "gray",
  windowCenter: 0.5,
  windowWidth: 1,
  opacity: 0.55,
  threshold: 0.12,
  mode: "dvr",
  showVolume: true,
  showSlices: true,
  slices: { axial: 0.57, coronal: 0.38, sagittal: 0.66 },
  clip: { enabled: true, azimuth: 35, elevation: 20, offset: 0.08 },
  showLabels: false,
  autoRotate: false,
};

/** Cores por eixo (convenção x = vermelho, y = verde, z = azul) + plano oblíquo. */
export const AXIS_COLORS = {
  sagittal: "#eb6263",
  coronal: "#0aac23",
  axial: "#338ced",
  oblique: "#8ef0c8",
} as const;

export const AXIS_LABELS: Record<SliceAxis, string> = {
  axial: "Axial",
  coronal: "Coronal",
  sagittal: "Sagital",
};

/** Normal do plano oblíquo no espaço local do volume (x, y, z). */
export const clipNormal = (azimuthDeg: number, elevationDeg: number): [number, number, number] => {
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (elevationDeg * Math.PI) / 180;
  return [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)];
};
