/**
 * Contrato de dados entre o Notebook 1 e o site.
 * O notebook grava `public/data/p01/manifest.json` + `<id>.u8.bin` (uint8, ordem z-y-x,
 * x varia mais rápido). Se nada disso existir, `loadManifest` gera um fantoma no navegador.
 */
import { FALLBACK_COLORMAPS, lstarCurve } from "./colormaps";

export type VolumeGroup = "intensidade" | "borda" | "textura" | "divergencia";

export type VolumeInfo = {
  id: string;
  nome: string;
  grupo: VolumeGroup;
  descricao: string;
  arquivo: string;
  histograma: number[];
};

export type MetricRow = {
  id: string;
  grupo: string;
  tempo_s: number;
  snr_sb?: number | null;
  cnr_lesao?: number | null;
  dice_ingenuo?: number | null;
  auroc_borda: number;
};

export type RegionRow = {
  regiao: string;
  "consenso de borda": number;
  div_bordas: number;
  div_intensidade: number;
  "% bordas contestadas": number;
};

export type ColorAudit = { mapa: string; "inversões de L*": number; "perceptualmente monotônico": boolean };

export type Manifest = {
  id: string;
  titulo: string;
  fonte: string;
  sintetico: boolean;
  seed: number;
  gerado_em: string;
  forma: [number, number, number];
  spacing_mm: [number, number, number];
  centro_lesao: [number, number, number];
  rotulos: Record<string, string>;
  volumes: VolumeInfo[];
  metricas: MetricRow[];
  divergencia_regioes: RegionRow[] | null;
  spearman: { ids: string[]; matriz: number[][] };
  colormaps: Record<string, number[][]>;
  lstar: Record<string, number[]>;
  auditoria_cores: ColorAudit[];
  /** malhas marching cubes do tumor (seção 13.1 do notebook) */
  malhas?: {
    arquivo: string;
    itens: { id: string; nome: string; cor: string; volume_ml: number; area_cm2: number; pos_offset: number; n_vertices: number; idx_offset: number; n_indices: number }[];
  };
};

export type LoadedManifest = Manifest & { origem: "notebook" | "navegador" };

const BASE = `${import.meta.env.BASE_URL}data/p01/`;
const cache = new Map<string, Uint8Array>();
const pending = new Map<string, Promise<Uint8Array>>();

export const loadManifest = async (): Promise<LoadedManifest> => {
  try {
    const resposta = await fetch(`${BASE}manifest.json`);
    if (!resposta.ok) throw new Error(String(resposta.status));
    const manifest = (await resposta.json()) as Manifest;
    return { ...manifest, origem: "notebook" };
  } catch {
    return buildFallback();
  }
};

export const loadVolume = (manifest: LoadedManifest, id: string): Promise<Uint8Array> => {
  const pronto = cache.get(id);
  if (pronto) return Promise.resolve(pronto);
  const emAndamento = pending.get(id);
  if (emAndamento) return emAndamento;

  const arquivo = id === "labels" ? "labels.u8.bin" : manifest.volumes.find((v) => v.id === id)?.arquivo;
  if (!arquivo) return Promise.reject(new Error(`volume desconhecido: ${id}`));

  const tarefa = fetch(`${BASE}${arquivo}`)
    .then((r) => {
      if (!r.ok) throw new Error(`${arquivo}: HTTP ${r.status}`);
      return r.arrayBuffer();
    })
    .then((buffer) => {
      const dados = new Uint8Array(buffer);
      const [nz, ny, nx] = manifest.forma;
      if (dados.length !== nz * ny * nx) throw new Error(`${arquivo}: tamanho inesperado`);
      cache.set(id, dados);
      pending.delete(id);
      return dados;
    });
  pending.set(id, tarefa);
  return tarefa;
};

/* ------------------------------------------------------------------------ */
/* Fallback reprodutível: mesmo espírito do fantoma do notebook, menor.     */
/* ------------------------------------------------------------------------ */

const mulberry32 = (seed: number) => () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const buildFallback = (): LoadedManifest => {
  const [nz, ny, nx] = [64, 88, 88];
  const n = nz * ny * nx;
  const rand = mulberry32(42);
  const labels = new Uint8Array(n);
  const original = new Uint8Array(n);
  const media = [0, 30, 140, 115, 225, 195, 80];

  for (let z = 0; z < nz; z++) {
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const i = (z * ny + y) * nx + x;
        const px = (x / (nx - 1)) * 2 - 1;
        const py = (y / (ny - 1)) * 2 - 1;
        const pz = (z / (nz - 1)) * 2 - 1;
        const raio = (px / 0.8) ** 2 + (py / 0.92) ** 2 + (pz / 0.86) ** 2;
        if (raio >= 1) continue;
        let rotulo = raio > 0.93 ? 1 : raio > 0.6 ? 2 : 3;
        for (const dx of [-0.12, 0.12]) {
          if (((px - dx) / 0.075) ** 2 + ((py + 0.06) / 0.3) ** 2 + ((pz - 0.05) / 0.2) ** 2 < 1) rotulo = 1;
        }
        const d = Math.hypot((pz - 0.18) / 0.9, py + 0.22, px - 0.34);
        if (d < 0.31) rotulo = 4;
        if (d < 0.17) rotulo = 5;
        if (d < 0.085) rotulo = 6;
        labels[i] = rotulo;
        original[i] = Math.max(0, Math.min(255, media[rotulo] + (rand() - 0.5) * 40));
      }
    }
  }

  const idx = (z: number, y: number, x: number) => (z * ny + y) * nx + x;
  const smooth = new Uint8Array(n);
  const gradient = new Uint8Array(n);
  for (let z = 1; z < nz - 1; z++) {
    for (let y = 1; y < ny - 1; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const i = idx(z, y, x);
        if (!labels[i]) continue;
        let soma = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) soma += original[idx(z + dz, y + dy, x + dx)];
        smooth[i] = soma / 27;
        const gx = original[idx(z, y, x + 1)] - original[idx(z, y, x - 1)];
        const gy = original[idx(z, y + 1, x)] - original[idx(z, y - 1, x)];
        const gz = original[idx(z + 1, y, x)] - original[idx(z - 1, y, x)];
        gradient[i] = Math.min(255, Math.hypot(gx, gy, gz) * 0.9);
      }
    }
  }

  const fake = { original, nlm: smooth, sobel: gradient, labels };
  for (const [id, dados] of Object.entries(fake)) cache.set(id, dados);

  const histogram = (dados: Uint8Array) => {
    const h = new Array(64).fill(0);
    dados.forEach((v, i) => labels[i] && h[v >> 2]++);
    return h;
  };
  const volume = (id: keyof typeof fake, nome: string, grupo: VolumeGroup, descricao: string): VolumeInfo => ({
    id,
    nome,
    grupo,
    descricao,
    arquivo: "",
    histograma: histogram(fake[id]),
  });

  return {
    origem: "navegador",
    id: "p01",
    titulo: "RM — fallback gerado no navegador",
    fonte: "Fantoma sintético gerado no navegador (seed=42)",
    sintetico: true,
    seed: 42,
    gerado_em: new Date().toISOString(),
    forma: [nz, ny, nx],
    spacing_mm: [1.6, 1.5, 1.5],
    centro_lesao: [Math.round(nz * 0.59), Math.round(ny * 0.39), Math.round(nx * 0.67)],
    rotulos: { "0": "fundo", "1": "LCR", "2": "subst. cinzenta", "3": "subst. branca", "4": "edema", "5": "tumor realçante", "6": "necrose" },
    volumes: [
      volume("original", "Original", "intensidade", "Fantoma com ruído uniforme."),
      volume("nlm", "Média 3×3×3", "intensidade", "Suavização simples (substitui o NLM no fallback)."),
      volume("sobel", "Gradiente", "borda", "Diferenças centrais 3D."),
    ],
    metricas: [],
    divergencia_regioes: null,
    spearman: { ids: [], matriz: [] },
    colormaps: FALLBACK_COLORMAPS,
    lstar: Object.fromEntries(Object.entries(FALLBACK_COLORMAPS).map(([k, lut]) => [k, lstarCurve(lut)])),
    auditoria_cores: [],
  };
};
