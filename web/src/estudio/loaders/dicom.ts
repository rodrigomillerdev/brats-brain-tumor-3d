import * as dicomParser from "dicom-parser";
import { fitVolume, toUint8 } from "./prepare";
import type { StudioVolume } from "../types";

/** Sintaxes de transferência sem compressão (o parser lê os pixels direto). */
const UNCOMPRESSED = new Set(["1.2.840.10008.1.2", "1.2.840.10008.1.2.1", "1.2.840.10008.1.2.2"]);

type Slice = {
  position: number;
  rows: number;
  cols: number;
  pixels: Float32Array;
  spacing: [number, number];
  thickness: number;
  series: string;
  meta: { modality: string; description: string; patient: string };
};

const numbers = (value: string | undefined) => (value ?? "").split("\\").map(Number).filter((n) => Number.isFinite(n));

const parseSlice = async (file: File): Promise<Slice> => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ds = dicomParser.parseDicom(bytes);
  const syntax = ds.string("x00020010") ?? "1.2.840.10008.1.2.1";
  if (!UNCOMPRESSED.has(syntax)) throw new Error(`compressão não suportada (${syntax})`);
  if ((ds.intString("x00280008") ?? 1) > 1) throw new Error("DICOM multi-frame não suportado");

  const rows = ds.uint16("x00280010") ?? 0;
  const cols = ds.uint16("x00280011") ?? 0;
  const bits = ds.uint16("x00280100") ?? 16;
  const signed = (ds.uint16("x00280103") ?? 0) === 1;
  const slope = ds.floatString("x00281053") ?? 1;
  const intercept = ds.floatString("x00281052") ?? 0;
  const element = ds.elements.x7fe00010;
  if (!element || !rows || !cols) throw new Error("sem dados de pixel");

  // Copia para um buffer alinhado antes de criar a visão tipada
  const raw = bytes.slice(element.dataOffset, element.dataOffset + element.length).buffer;
  const source = bits === 8 ? new Uint8Array(raw) : signed ? new Int16Array(raw) : new Uint16Array(raw);
  const pixels = new Float32Array(rows * cols);
  for (let i = 0; i < pixels.length; i++) pixels[i] = source[i] * slope + intercept;

  const ipp = numbers(ds.string("x00200032"));
  const iop = numbers(ds.string("x00200037"));
  const normal = iop.length === 6
    ? [iop[1] * iop[5] - iop[2] * iop[4], iop[2] * iop[3] - iop[0] * iop[5], iop[0] * iop[4] - iop[1] * iop[3]]
    : [0, 0, 1];
  // Ordenar pela projeção da posição na normal do corte (não pelo InstanceNumber)
  const position = ipp.length === 3 ? ipp[0] * normal[0] + ipp[1] * normal[1] + ipp[2] * normal[2] : ds.intString("x00200013") ?? 0;
  const [rowSpacing = 1, colSpacing = 1] = numbers(ds.string("x00280030"));

  return {
    position,
    rows,
    cols,
    pixels,
    spacing: [colSpacing, rowSpacing],
    thickness: ds.floatString("x00180050") ?? 1,
    series: ds.string("x0020000e") ?? "série",
    meta: {
      modality: ds.string("x00080060") ?? "?",
      description: ds.string("x0008103e") ?? "",
      patient: ds.string("x00100020") ?? "anônimo",
    },
  };
};

export const loadDicomSeries = async (files: File[], onProgress?: (fraction: number) => void): Promise<StudioVolume> => {
  const candidates = files.filter((f) => !f.name.startsWith(".") && !/\.(json|txt|xml|jpg|png)$/i.test(f.name));
  const slices: Slice[] = [];
  const errors = new Map<string, number>();
  for (const [index, file] of candidates.entries()) {
    try {
      slices.push(await parseSlice(file));
    } catch (error) {
      const reason = error instanceof Error ? error.message : "arquivo ilegível";
      errors.set(reason, (errors.get(reason) ?? 0) + 1);
    }
    if (index % 8 === 0) onProgress?.(index / candidates.length);
  }
  if (slices.length < 2) {
    const why = [...errors.entries()].map(([r, n]) => `${n}× ${r}`).join("; ");
    throw new Error(`nenhuma série DICOM legível com 2+ cortes${why ? ` (${why})` : ""}`);
  }

  // Fica com a maior série e com cortes do mesmo tamanho
  const bySeries = Map.groupBy(slices, (s) => s.series);
  const series = [...bySeries.values()].sort((a, b) => b.length - a.length)[0];
  const { rows, cols } = series[0];
  const stack = series.filter((s) => s.rows === rows && s.cols === cols).sort((a, b) => a.position - b.position);

  const gaps = stack.slice(1).map((s, i) => Math.abs(s.position - stack[i].position)).sort((a, b) => a - b);
  const dz = gaps[Math.floor(gaps.length / 2)] || stack[0].thickness;
  const nz = stack.length;
  const values = new Float32Array(cols * rows * nz);
  stack.forEach((s, k) => values.set(s.pixels, k * rows * cols));

  const fitted = fitVolume({ values, dims: [cols, rows, nz], spacing: [stack[0].spacing[0], stack[0].spacing[1], dz] });
  const { data, low, high } = toUint8(fitted.values);
  const [nx, ny, mz] = fitted.dims;
  const { modality, description } = stack[0].meta;

  return {
    name: description || `Série ${modality}`,
    source: "dicom",
    forma: [mz, ny, nx],
    spacing: [fitted.spacing[2], fitted.spacing[1], fitted.spacing[0]],
    data,
    labels: null,
    center: [0.5, 0.5, 0.5],
    info: [
      ["modalidade", modality],
      ["descrição", description || "—"],
      ["cortes lidos", `${nz} de ${candidates.length} arquivos${bySeries.size > 1 ? ` · ${bySeries.size} séries (usada a maior)` : ""}`],
      ["matriz original", `${cols}×${rows}×${nz}`],
      ["no Estúdio", `${nx}×${ny}×${mz}`],
      ["voxel (mm)", fitted.spacing.map((s) => s.toFixed(2)).join(" × ")],
      ["janela robusta", `${low.toFixed(0)} → ${high.toFixed(0)}`],
      ["ignorados", errors.size ? [...errors.entries()].map(([r, n]) => `${n}× ${r}`).join("; ") : "—"],
    ],
  };
};
