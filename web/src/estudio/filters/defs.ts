/** Catálogo dos filtros que rodam no navegador (Web Worker), com parâmetros ajustáveis. */

export type ParamSpec = { key: string; label: string; min: number; max: number; step: number; value: number; unit?: string; decimals?: number };

export type BrowserFilter = {
  id: string;
  nome: string;
  grupo: "Suavização" | "Realce" | "Bordas" | "Segmentação";
  descricao: string;
  params: ParamSpec[];
};

export const BROWSER_FILTERS: BrowserFilter[] = [
  { id: "original", nome: "Original", grupo: "Suavização", descricao: "Volume normalizado, sem filtro.", params: [] },
  {
    id: "gaussiano",
    nome: "Gaussiano 3D",
    grupo: "Suavização",
    descricao: "Convolução separável; σ em milímetros, respeitando o voxel anisotrópico.",
    params: [{ key: "sigma", label: "σ", min: 0.3, max: 4, step: 0.1, value: 1.2, unit: " mm", decimals: 1 }],
  },
  {
    id: "mediana",
    nome: "Mediana 3×3×3",
    grupo: "Suavização",
    descricao: "Remove ruído impulsivo preservando bordas. É o filtro mais lento (27 vizinhos por voxel).",
    params: [{ key: "iteracoes", label: "Passadas", min: 1, max: 3, step: 1, value: 1, decimals: 0 }],
  },
  {
    id: "perona_malik",
    nome: "Perona-Malik",
    grupo: "Suavização",
    descricao: "Difusão anisotrópica: suaviza onde o gradiente é pequeno e para nas bordas (γ = 0,1 < 1/6).",
    params: [
      { key: "iteracoes", label: "Iterações", min: 1, max: 30, step: 1, value: 10, decimals: 0 },
      { key: "kappa", label: "κ (limiar de borda)", min: 0.01, max: 0.3, step: 0.01, value: 0.06, decimals: 2 },
    ],
  },
  {
    id: "unsharp",
    nome: "Unsharp mask",
    grupo: "Realce",
    descricao: "Soma ao volume a diferença entre ele e sua versão borrada: realça detalhes finos.",
    params: [
      { key: "sigma", label: "σ", min: 0.5, max: 4, step: 0.1, value: 1.5, unit: " mm", decimals: 1 },
      { key: "amount", label: "Intensidade", min: 0.2, max: 3, step: 0.1, value: 1.2, decimals: 1 },
    ],
  },
  {
    id: "gama",
    nome: "Correção gama",
    grupo: "Realce",
    descricao: "γ < 1 clareia tons escuros; γ > 1 destaca hiperintensidades.",
    params: [{ key: "gamma", label: "γ", min: 0.3, max: 3, step: 0.05, value: 1.6, decimals: 2 }],
  },
  {
    id: "equalizacao",
    nome: "Equalização de histograma",
    grupo: "Realce",
    descricao: "Equalização global dentro do cérebro (a versão adaptativa, CLAHE 3D, vem do notebook).",
    params: [],
  },
  {
    id: "sobel",
    nome: "Sobel 3D",
    grupo: "Bordas",
    descricao: "Magnitude do gradiente com núcleos de Sobel 3×3×3 separáveis.",
    params: [{ key: "presmooth", label: "Suavização prévia σ", min: 0, max: 2, step: 0.1, value: 0.6, unit: " mm", decimals: 1 }],
  },
  {
    id: "log",
    nome: "LoG",
    grupo: "Bordas",
    descricao: "|Laplaciano do Gaussiano|: responde a bordas e manchas na escala σ.",
    params: [{ key: "sigma", label: "σ", min: 0.6, max: 4, step: 0.1, value: 1.5, unit: " mm", decimals: 1 }],
  },
  {
    id: "otsu",
    nome: "Limiar de Otsu",
    grupo: "Segmentação",
    descricao: "Limiar automático (multi-classe) dentro do cérebro: separa a classe mais brilhante — no FLAIR, o edema.",
    params: [{ key: "classes", label: "Classes", min: 2, max: 4, step: 1, value: 3, decimals: 0 }],
  },
];

export const defaultParams = (filter: BrowserFilter): Record<string, number> =>
  Object.fromEntries(filter.params.map((p) => [p.key, p.value]));

export type FilterRequest = {
  id: number;
  filter: string;
  params: Record<string, number>;
  data: Uint8Array;
  forma: [number, number, number];
  spacing: [number, number, number];
};

export type FilterResponse =
  | { id: number; type: "progress"; value: number }
  | { id: number; type: "done"; data: Uint8Array; ms: number; note?: string }
  | { id: number; type: "error"; message: string };
