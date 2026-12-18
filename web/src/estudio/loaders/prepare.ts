/** Pré-processamento comum a NIfTI e DICOM: reamostragem para caber na GPU/CPU e normalização robusta. */

export type RawVolume = {
  values: Float32Array;
  /** [nx, ny, nz] */
  dims: [number, number, number];
  /** [sx, sy, sz] em mm */
  spacing: [number, number, number];
};

/** Limite de voxels: ~4,2 mi (≈ 160³) mantém os filtros em CPU abaixo de alguns segundos. */
export const MAX_VOXELS = 4_200_000;

/** Reamostra (trilinear, ou vizinho mais próximo para rótulos) até caber em MAX_VOXELS. */
export const fitVolume = (raw: RawVolume, nearest = false, targetDims?: [number, number, number]): RawVolume => {
  const [nx, ny, nz] = raw.dims;
  const total = nx * ny * nz;
  let dims = targetDims;
  if (!dims) {
    if (total <= MAX_VOXELS) return raw;
    const factor = Math.cbrt(total / MAX_VOXELS);
    dims = [Math.max(2, Math.round(nx / factor)), Math.max(2, Math.round(ny / factor)), Math.max(2, Math.round(nz / factor))];
  }
  const [mx, my, mz] = dims;
  if (mx === nx && my === ny && mz === nz) return raw;
  const out = new Float32Array(mx * my * mz);
  const src = raw.values;
  const sample = (x: number, y: number, z: number) => src[(z * ny + y) * nx + x];

  for (let z = 0; z < mz; z++) {
    const fz = Math.min(nz - 1, Math.max(0, ((z + 0.5) * nz) / mz - 0.5));
    const z0 = Math.floor(fz), z1 = Math.min(nz - 1, z0 + 1), tz = fz - z0;
    for (let y = 0; y < my; y++) {
      const fy = Math.min(ny - 1, Math.max(0, ((y + 0.5) * ny) / my - 0.5));
      const y0 = Math.floor(fy), y1 = Math.min(ny - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < mx; x++) {
        const fx = Math.min(nx - 1, Math.max(0, ((x + 0.5) * nx) / mx - 0.5));
        const o = (z * my + y) * mx + x;
        if (nearest) {
          out[o] = sample(Math.round(fx), Math.round(fy), Math.round(fz));
          continue;
        }
        const x0 = Math.floor(fx), x1 = Math.min(nx - 1, x0 + 1), tx = fx - x0;
        const c00 = sample(x0, y0, z0) * (1 - tx) + sample(x1, y0, z0) * tx;
        const c10 = sample(x0, y1, z0) * (1 - tx) + sample(x1, y1, z0) * tx;
        const c01 = sample(x0, y0, z1) * (1 - tx) + sample(x1, y0, z1) * tx;
        const c11 = sample(x0, y1, z1) * (1 - tx) + sample(x1, y1, z1) * tx;
        out[o] = (c00 * (1 - ty) + c10 * ty) * (1 - tz) + (c01 * (1 - ty) + c11 * ty) * tz;
      }
    }
  }
  return {
    values: out,
    dims: [mx, my, mz],
    spacing: [(raw.spacing[0] * nx) / mx, (raw.spacing[1] * ny) / my, (raw.spacing[2] * nz) / mz],
  };
};

/** Inverte o eixo y (polo anterior no topo do corte axial, igual ao notebook). */
export const flipY = (values: Float32Array, [nx, ny, nz]: [number, number, number]): Float32Array => {
  const out = new Float32Array(values.length);
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++) out.set(values.subarray((z * ny + y) * nx, (z * ny + y + 1) * nx), (z * ny + (ny - 1 - y)) * nx);
  return out;
};

/** Percentis aproximados por amostragem (rápido mesmo com milhões de voxels). */
const percentiles = (values: Float32Array, ps: number[], keep: (v: number) => boolean): number[] => {
  const step = Math.max(1, Math.floor(values.length / 400_000));
  const sample: number[] = [];
  for (let i = 0; i < values.length; i += step) if (keep(values[i])) sample.push(values[i]);
  if (!sample.length) return ps.map(() => 0);
  sample.sort((a, b) => a - b);
  return ps.map((p) => sample[Math.min(sample.length - 1, Math.floor((p / 100) * sample.length))]);
};

/**
 * Normaliza para uint8 com percentis 0,5–99,5 calculados só no "tecido" (acima do fundo),
 * a mesma regra da seção 4 do notebook: voxels quentes isolados não definem a escala.
 */
export const toUint8 = (values: Float32Array): { data: Uint8Array; low: number; high: number } => {
  let min = Infinity;
  for (let i = 0; i < values.length; i += 7) if (values[i] < min) min = values[i];
  const [floor] = percentiles(values, [2], () => true);
  const background = Math.max(min, floor);
  const [low, high] = percentiles(values, [0.5, 99.5], (v) => v > background + 1e-6);
  const range = Math.max(high - low, 1e-6);
  const data = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    data[i] = v <= background ? 0 : Math.max(1, Math.min(255, Math.round(((v - low) / range) * 255)));
  }
  return { data, low, high };
};

/** Rótulos BraTS (1 necrose, 2 edema, 4 realçante) → convenção do notebook (6, 4, 5). */
export const remapLabels = (values: Float32Array): Uint8Array => {
  const out = new Uint8Array(values.length);
  const seen = new Set<number>();
  for (let i = 0; i < values.length; i += 13) seen.add(Math.round(values[i]));
  const isBrats = [...seen].every((v) => v === 0 || v === 1 || v === 2 || v === 4);
  for (let i = 0; i < values.length; i++) {
    const v = Math.round(values[i]);
    if (!v) continue;
    out[i] = isBrats ? (v === 1 ? 6 : v === 2 ? 4 : v === 4 ? 5 : 0) : Math.min(6, 3 + v);
  }
  return out;
};

/** Centro de massa da lesão (rótulos ≥ 4), em fração [z, y, x]; centro do volume se não houver. */
export const lesionCenter = (labels: Uint8Array | null, [nz, ny, nx]: [number, number, number]): [number, number, number] => {
  if (!labels) return [0.5, 0.5, 0.5];
  let sx = 0, sy = 0, sz = 0, n = 0;
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++)
        if (labels[(z * ny + y) * nx + x] >= 4) {
          sx += x; sy += y; sz += z; n++;
        }
  return n ? [sz / n / (nz - 1), sy / n / (ny - 1), sx / n / (nx - 1)] : [0.5, 0.5, 0.5];
};
