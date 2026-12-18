/** Tipos compartilhados pelo Estúdio 3D. Convenções: forma = [nz, ny, nx], spacing = [sz, sy, sx] em mm,
 *  dados uint8 com x variando mais rápido (mesmo layout de THREE.Data3DTexture). */

export type VolumeSource = "notebook" | "nifti" | "dicom" | "fallback";

export type { MeshData } from "../lib/meshes";

export type StudioVolume = {
  name: string;
  source: VolumeSource;
  forma: [number, number, number];
  spacing: [number, number, number];
  data: Uint8Array;
  labels: Uint8Array | null;
  /** linhas de metadados para o painel "Dados" */
  info: [string, string][];
  /** centro da lesão em fração [z, y, x] (ou centro do volume) */
  center: [number, number, number];
};

export type CutMode = "nenhum" | "ortogonal" | "obliquo" | "caixa" | "esfera" | "octante";
export type RenderMode = "dvr" | "mip" | "iso" | "malha";
export type LabelMode = "off" | "tint" | "only";
export type CameraPreset = "perspectiva" | "superior" | "anterior" | "lateral" | "lesao";

export type Vec3 = [number, number, number];

export type CutState = {
  mode: CutMode;
  cap: boolean;
  plane: { azimuth: number; elevation: number; offset: number };
  /** caixa em fração [x, y, z] 0–1 */
  boxMin: Vec3;
  boxMax: Vec3;
  sphereRadius: number;
  octantFlip: Vec3;
  /** esfera e octante seguem a mira dos cortes 2D */
  followCrosshair: boolean;
};

export type StudioState = {
  renderMode: RenderMode;
  colormap: string;
  windowCenter: number;
  windowWidth: number;
  opacity: number;
  threshold: number;
  isoLevel: number;
  /** mira em fração [z, y, x] → axial, coronal, sagital */
  slices: { axial: number; coronal: number; sagittal: number };
  showSlices: boolean;
  cut: CutState;
  labelMode: LabelMode;
  labelOn: { edema: boolean; realcante: boolean; necrose: boolean };
  meshOpacity: number;
  showBrainMesh: boolean;
  autoRotate: boolean;
};

export const DEFAULT_STATE: StudioState = {
  renderMode: "dvr",
  colormap: "gray",
  windowCenter: 0.5,
  windowWidth: 1,
  opacity: 0.6,
  threshold: 0.1,
  isoLevel: 0.35,
  slices: { axial: 0.5, coronal: 0.5, sagittal: 0.5 },
  showSlices: false,
  cut: {
    mode: "octante",
    cap: true,
    plane: { azimuth: 30, elevation: 15, offset: 0.05 },
    boxMin: [0.15, 0.15, 0.2],
    boxMax: [0.85, 0.75, 0.8],
    sphereRadius: 0.22,
    octantFlip: [1, -1, 1],
    followCrosshair: true,
  },
  labelMode: "tint",
  labelOn: { edema: true, realcante: true, necrose: true },
  meshOpacity: 1,
  showBrainMesh: true,
  autoRotate: false,
};
