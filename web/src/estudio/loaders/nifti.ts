import * as nifti from "nifti-reader-js";
import { fitVolume, flipY, lesionCenter, remapLabels, toUint8, type RawVolume } from "./prepare";
import type { StudioVolume } from "../types";

const DATATYPE_NAMES: Record<number, string> = {
  2: "uint8", 4: "int16", 8: "int32", 16: "float32", 64: "float64", 256: "int8", 512: "uint16", 768: "uint32",
};

/** Lê um .nii ou .nii.gz e devolve valores float32 já com scl_slope/scl_inter aplicados. */
export const readNiftiRaw = async (file: File): Promise<RawVolume & { header: nifti.NIFTI1 | nifti.NIFTI2 }> => {
  let buffer: ArrayBuffer = await file.arrayBuffer();
  if (nifti.isCompressed(buffer)) buffer = (await nifti.decompressAsync(buffer)) as ArrayBuffer;
  if (!nifti.isNIFTI(buffer)) throw new Error(`${file.name} não é um arquivo NIfTI válido`);

  const header = nifti.readHeader(buffer);
  const image = nifti.readImage(header, buffer);
  const [, nx, ny, nz = 1] = header.dims;
  const [, sx = 1, sy = 1, sz = 1] = header.pixDims;
  const count = nx * ny * nz; // em séries 4D, só o primeiro volume
  if (nz < 2) throw new Error(`${file.name} tem só um corte; o Estúdio precisa de um volume 3D`);

  const view = new DataView(image);
  const little = header.littleEndian;
  const readers: Record<number, [number, (o: number) => number]> = {
    2: [1, (o) => view.getUint8(o)],
    256: [1, (o) => view.getInt8(o)],
    4: [2, (o) => view.getInt16(o, little)],
    512: [2, (o) => view.getUint16(o, little)],
    8: [4, (o) => view.getInt32(o, little)],
    768: [4, (o) => view.getUint32(o, little)],
    16: [4, (o) => view.getFloat32(o, little)],
    64: [8, (o) => view.getFloat64(o, little)],
  };
  const reader = readers[header.datatypeCode];
  if (!reader) throw new Error(`tipo de dado NIfTI não suportado: código ${header.datatypeCode}`);
  const [bytes, read] = reader;

  const slope = header.scl_slope && Number.isFinite(header.scl_slope) ? header.scl_slope : 1;
  const inter = Number.isFinite(header.scl_inter) ? header.scl_inter : 0;
  const values = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const v = read(i * bytes);
    values[i] = Number.isFinite(v) ? v * slope + inter : 0;
  }
  return { values: flipY(values, [nx, ny, nz]), dims: [nx, ny, nz], spacing: [Math.abs(sx) || 1, Math.abs(sy) || 1, Math.abs(sz) || 1], header };
};

export const loadNiftiVolume = async (file: File, segFile?: File): Promise<StudioVolume> => {
  const raw = await readNiftiRaw(file);
  const fitted = fitVolume(raw);
  const { data, low, high } = toUint8(fitted.values);
  const [nx, ny, nz] = fitted.dims;
  const forma: [number, number, number] = [nz, ny, nx];

  let labels: Uint8Array | null = null;
  if (segFile) {
    const seg = await readNiftiRaw(segFile);
    if (seg.dims.join() !== raw.dims.join()) throw new Error(`segmentação ${seg.dims.join("×")} ≠ volume ${raw.dims.join("×")}`);
    labels = remapLabels(fitVolume(seg, true, fitted.dims).values);
  }

  const [ox, oy, oz] = raw.dims;
  return {
    name: file.name,
    source: "nifti",
    forma,
    spacing: [fitted.spacing[2], fitted.spacing[1], fitted.spacing[0]],
    data,
    labels,
    center: lesionCenter(labels, forma),
    info: [
      ["arquivo", file.name],
      ["formato", `NIfTI-${raw.header instanceof nifti.NIFTI2 ? 2 : 1} · ${DATATYPE_NAMES[raw.header.datatypeCode] ?? raw.header.datatypeCode}`],
      ["dimensões originais", `${ox}×${oy}×${oz}`],
      ["no Estúdio", `${nx}×${ny}×${nz}${ox * oy * oz > nx * ny * nz ? " (reamostrado)" : ""}`],
      ["voxel (mm)", fitted.spacing.map((s) => s.toFixed(2)).join(" × ")],
      ["janela robusta", `${low.toFixed(1)} → ${high.toFixed(1)}`],
      ["segmentação", segFile ? segFile.name : "—"],
    ],
  };
};

export const loadNiftiLabels = async (segFile: File, volume: StudioVolume): Promise<Uint8Array> => {
  const seg = await readNiftiRaw(segFile);
  const [nz, ny, nx] = volume.forma;
  return remapLabels(fitVolume(seg, true, [nx, ny, nz]).values);
};
