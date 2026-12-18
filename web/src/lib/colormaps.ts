/**
 * Tabelas de cor de fallback (quando o manifesto do notebook não existe) e utilidades.
 * Com o notebook rodado, o site usa as tabelas exatas do matplotlib vindas do manifesto.
 */

type Anchor = [number, number, number];

const interpolate = (anchors: Anchor[]): number[][] =>
  Array.from({ length: 256 }, (_, i) => {
    const t = (i / 255) * (anchors.length - 1);
    const k = Math.min(Math.floor(t), anchors.length - 2);
    const f = t - k;
    return anchors[k].map((c, j) => Math.round(c + (anchors[k + 1][j] - c) * f));
  });

const jet = (): number[][] =>
  Array.from({ length: 256 }, (_, i) => {
    const v = i / 255;
    const channel = (center: number) => Math.round(255 * Math.max(0, Math.min(1, 1.5 - Math.abs(4 * v - center))));
    return [channel(3), channel(2), channel(1)];
  });

export const FALLBACK_COLORMAPS: Record<string, number[][]> = {
  gray: interpolate([[0, 0, 0], [255, 255, 255]]),
  viridis: interpolate([[68, 1, 84], [59, 82, 139], [33, 145, 140], [94, 201, 98], [253, 231, 37]]),
  magma: interpolate([[0, 0, 4], [81, 18, 124], [183, 55, 121], [252, 137, 97], [252, 253, 191]]),
  jet: jet(),
};

/** Luminância CIELAB L* de uma cor sRGB 0–255. */
export const lstar = ([r, g, b]: number[]): number => {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const y = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
};

export const lstarCurve = (lut: number[][]): number[] =>
  Array.from({ length: 32 }, (_, i) => Math.round(lstar(lut[i * 8]) * 100) / 100);

export const lutToCss = (lut: number[][], stops = 12): string =>
  `linear-gradient(90deg, ${Array.from({ length: stops }, (_, i) => {
    const [r, g, b] = lut[Math.round((i / (stops - 1)) * 255)];
    return `rgb(${r} ${g} ${b}) ${((i / (stops - 1)) * 100).toFixed(1)}%`;
  }).join(", ")})`;

/** Cores dos rótulos de lesão no overlay (iguais no 2D e no GLSL). */
export const LABEL_COLORS: Record<number, [number, number, number]> = {
  4: [245, 181, 68], // edema
  5: [255, 98, 89], // tumor realçante
  6: [152, 135, 239], // necrose
};
