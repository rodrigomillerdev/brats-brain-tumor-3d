/// <reference lib="webworker" />
/**
 * Filtros 3D em CPU, fora da thread principal. Entrada e saída uint8 (x mais rápido);
 * o trabalho interno é em float32. "Cérebro" = voxels > 0 da entrada (fundo fica 0).
 */
import type { FilterRequest, FilterResponse } from "./defs";

type Dims = { nx: number; ny: number; nz: number };

let currentId = 0;
const post = (message: FilterResponse, transfer: Transferable[] = []) => (self as DedicatedWorkerGlobalScope).postMessage(message, transfer);
const progress = (value: number) => post({ id: currentId, type: "progress", value });

/* ------------------------------------------------------------------ utilidades */

const toFloat = (data: Uint8Array) => Float32Array.from(data, (v) => v / 255);

const kernel1d = (sigmaVoxels: number) => {
  const radius = Math.max(1, Math.ceil(sigmaVoxels * 3));
  const k = new Float32Array(2 * radius + 1);
  let sum = 0;
  for (let i = -radius; i <= radius; i++) sum += k[i + radius] = Math.exp(-(i * i) / (2 * sigmaVoxels * sigmaVoxels));
  return k.map((v) => v / sum);
};

/** Convolução 1D ao longo de um eixo (0 = x, 1 = y, 2 = z), borda replicada. */
const convolveAxis = (src: Float32Array, { nx, ny, nz }: Dims, axis: 0 | 1 | 2, k: Float32Array) => {
  const out = new Float32Array(src.length);
  const r = (k.length - 1) / 2;
  const n = [nx, ny, nz][axis];
  const stride = [1, nx, nx * ny][axis];
  for (let z = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++) {
        const i = (z * ny + y) * nx + x;
        const pos = [x, y, z][axis];
        let acc = 0;
        for (let j = -r; j <= r; j++) {
          const p = Math.min(n - 1, Math.max(0, pos + j));
          acc += src[i + (p - pos) * stride] * k[j + r];
        }
        out[i] = acc;
      }
  return out;
};

/** Gaussiano 3D separável com σ em mm convertido por eixo (respeita voxel anisotrópico). */
const gaussian = (src: Float32Array, dims: Dims, sigmaMm: number, spacing: [number, number, number]) => {
  if (sigmaMm <= 0) return src;
  const [sz, sy, sx] = spacing;
  let out = convolveAxis(src, dims, 0, kernel1d(Math.max(0.3, sigmaMm / sx)));
  progress(0.33);
  out = convolveAxis(out, dims, 1, kernel1d(Math.max(0.3, sigmaMm / sy)));
  progress(0.66);
  return convolveAxis(out, dims, 2, kernel1d(Math.max(0.3, sigmaMm / sz)));
};

/** Escala para uint8 pelo percentil 99,5 dentro do cérebro (filtros de borda, sem unidade natural). */
const robustToUint8 = (values: Float32Array, mask: Uint8Array) => {
  const sample: number[] = [];
  const step = Math.max(1, Math.floor(values.length / 300_000));
  for (let i = 0; i < values.length; i += step) if (mask[i]) sample.push(values[i]);
  sample.sort((a, b) => a - b);
  const hi = sample[Math.floor(sample.length * 0.995)] || 1;
  const out = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) if (mask[i]) out[i] = Math.max(1, Math.min(255, Math.round((values[i] / hi) * 255)));
  return out;
};

const clampToUint8 = (values: Float32Array, mask: Uint8Array) => {
  const out = new Uint8Array(values.length);
  for (let i = 0; i < values.length; i++) if (mask[i]) out[i] = Math.max(1, Math.min(255, Math.round(values[i] * 255)));
  return out;
};

/* ------------------------------------------------------------------ filtros */

const median = (src: Uint8Array, { nx, ny, nz }: Dims, passes: number) => {
  let current = src;
  const window = new Uint8Array(27);
  for (let pass = 0; pass < passes; pass++) {
    const out = new Uint8Array(current.length);
    for (let z = 0; z < nz; z++) {
      if (z % 8 === 0) progress((pass + z / nz) / passes);
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const i = (z * ny + y) * nx + x;
          if (!src[i]) continue;
          let n = 0;
          for (let dz = -1; dz <= 1; dz++) {
            const zz = Math.min(nz - 1, Math.max(0, z + dz));
            for (let dy = -1; dy <= 1; dy++) {
              const yy = Math.min(ny - 1, Math.max(0, y + dy));
              for (let dx = -1; dx <= 1; dx++) window[n++] = current[(zz * ny + yy) * nx + Math.min(nx - 1, Math.max(0, x + dx))];
            }
          }
          // ordenação por inserção parcial até o 14º elemento (a mediana de 27)
          for (let a = 0; a <= 13; a++) {
            let m = a;
            for (let b = a + 1; b < 27; b++) if (window[b] < window[m]) m = b;
            const t = window[a]; window[a] = window[m]; window[m] = t;
          }
          out[i] = Math.max(1, window[13]);
        }
    }
    current = out;
  }
  return current;
};

const peronaMalik = (src: Float32Array, { nx, ny, nz }: Dims, iterations: number, kappa: number, mask: Uint8Array) => {
  let u = src.slice();
  const strides = [1, nx, nx * ny];
  const sizes = [nx, ny, nz];
  for (let it = 0; it < iterations; it++) {
    progress(it / iterations);
    const next = u.slice();
    for (let z = 0; z < nz; z++)
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          const i = (z * ny + y) * nx + x;
          if (!mask[i]) continue;
          const pos = [x, y, z];
          let flux = 0;
          for (let a = 0; a < 3; a++) {
            for (const d of [-1, 1]) {
              const p = pos[a] + d;
              if (p < 0 || p >= sizes[a]) continue; // fluxo zero na borda
              const diff = u[i + d * strides[a]] - u[i];
              flux += Math.exp(-((diff / kappa) ** 2)) * diff;
            }
          }
          next[i] = u[i] + 0.1 * flux;
        }
    u = next;
  }
  return u;
};

const sobel = (src: Float32Array, dims: Dims) => {
  const smooth = new Float32Array([1, 2, 1].map((v) => v / 4));
  const derive = new Float32Array([1, 0, -1]); // convolução invertida → diferença central
  const component = (axis: 0 | 1 | 2) => {
    let g = src;
    for (const a of [0, 1, 2] as const) g = convolveAxis(g, dims, a, a === axis ? derive : smooth);
    return g;
  };
  const gx = component(0);
  progress(0.4);
  const gy = component(1);
  progress(0.7);
  const gz = component(2);
  return gx.map((v, i) => Math.hypot(v, gy[i], gz[i]));
};

const laplacian = (src: Float32Array, { nx, ny, nz }: Dims) => {
  const out = new Float32Array(src.length);
  for (let z = 1; z < nz - 1; z++)
    for (let y = 1; y < ny - 1; y++)
      for (let x = 1; x < nx - 1; x++) {
        const i = (z * ny + y) * nx + x;
        out[i] = Math.abs(src[i - 1] + src[i + 1] + src[i - nx] + src[i + nx] + src[i - nx * ny] + src[i + nx * ny] - 6 * src[i]);
      }
  return out;
};

const histogramEqualize = (data: Uint8Array, mask: Uint8Array) => {
  const hist = new Float64Array(256);
  let total = 0;
  data.forEach((v, i) => mask[i] && (hist[v]++, total++));
  const cdf = new Float64Array(256);
  hist.reduce((acc, h, v) => (cdf[v] = acc + h), 0);
  const out = new Uint8Array(data.length);
  data.forEach((v, i) => mask[i] && (out[i] = Math.max(1, Math.round((cdf[v] / total) * 255))));
  return out;
};

/** Multi-Otsu por busca exaustiva no histograma de 256 níveis (2 a 4 classes). */
const otsuThresholds = (data: Uint8Array, mask: Uint8Array, classes: number) => {
  const hist = new Float64Array(256);
  data.forEach((v, i) => mask[i] && hist[v]++);
  const p = new Float64Array(257), m = new Float64Array(257);
  for (let i = 0; i < 256; i++) {
    p[i + 1] = p[i] + hist[i];
    m[i + 1] = m[i] + i * hist[i];
  }
  const between = (a: number, b: number) => {
    const w = p[b] - p[a];
    return w > 0 ? (m[b] - m[a]) ** 2 / w : 0;
  };
  let best = -1, thresholds: number[] = [];
  const step = classes === 4 ? 2 : 1; // 4 classes: busca em passos de 2 para ficar rápido
  if (classes === 2) for (let t = 1; t < 256; t++) { const s = between(0, t) + between(t, 256); if (s > best) { best = s; thresholds = [t]; } }
  if (classes === 3) for (let a = 1; a < 255; a++) for (let b = a + 1; b < 256; b++) { const s = between(0, a) + between(a, b) + between(b, 256); if (s > best) { best = s; thresholds = [a, b]; } }
  if (classes === 4) for (let a = 1; a < 254; a += step) for (let b = a + 1; b < 255; b += step) for (let c = b + 1; c < 256; c += step) { const s = between(0, a) + between(a, b) + between(b, c) + between(c, 256); if (s > best) { best = s; thresholds = [a, b, c]; } }
  return thresholds;
};

/* ------------------------------------------------------------------ despacho */

self.onmessage = (event: MessageEvent<FilterRequest>) => {
  const { id, filter, params, data, forma, spacing } = event.data;
  currentId = id;
  const dims: Dims = { nx: forma[2], ny: forma[1], nz: forma[0] };
  const mask = Uint8Array.from(data, (v) => (v > 0 ? 1 : 0));
  const start = performance.now();
  let note: string | undefined;

  try {
    let out: Uint8Array;
    switch (filter) {
      case "original":
        out = data;
        break;
      case "gaussiano":
        out = clampToUint8(gaussian(toFloat(data), dims, params.sigma, spacing), mask);
        break;
      case "mediana":
        out = median(data, dims, params.iteracoes);
        break;
      case "perona_malik":
        out = clampToUint8(peronaMalik(toFloat(data), dims, params.iteracoes, params.kappa, mask), mask);
        break;
      case "unsharp": {
        const f = toFloat(data);
        const blur = gaussian(f, dims, params.sigma, spacing);
        out = clampToUint8(f.map((v, i) => v + params.amount * (v - blur[i])), mask);
        break;
      }
      case "gama":
        out = clampToUint8(toFloat(data).map((v) => v ** params.gamma), mask);
        break;
      case "equalizacao":
        out = histogramEqualize(data, mask);
        break;
      case "sobel":
        out = robustToUint8(sobel(gaussian(toFloat(data), dims, params.presmooth, spacing), dims), mask);
        break;
      case "log":
        out = robustToUint8(laplacian(gaussian(toFloat(data), dims, params.sigma, spacing), dims), mask);
        break;
      case "otsu": {
        const thresholds = otsuThresholds(data, mask, params.classes);
        const top = thresholds[thresholds.length - 1];
        out = data.map((v, i) => (mask[i] ? (v >= top ? 255 : 40) : 0));
        note = `limiares: ${thresholds.join(", ")} (de 255)`;
        break;
      }
      default:
        throw new Error(`filtro desconhecido: ${filter}`);
    }
    const copy = out === data ? data.slice() : out;
    post({ id, type: "done", data: copy, ms: performance.now() - start, note }, [copy.buffer]);
  } catch (error) {
    post({ id, type: "error", message: error instanceof Error ? error.message : String(error) });
  }
};
