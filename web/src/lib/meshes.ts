import type { LoadedManifest } from "./volume";

/** Malha triangulada exportada pelo notebook (marching cubes), em coordenadas locais [-0,5; 0,5]. */
export type MeshData = {
  id: string;
  nome: string;
  cor: string;
  volumeMl: number;
  areaCm2: number;
  positions: Float32Array;
  indices: Uint32Array;
};

/** Lê `meshes.bin` (posições float32 + índices uint32) descrito em `manifest.malhas`. */
export const loadMeshes = async (manifest: LoadedManifest): Promise<MeshData[]> => {
  const meta = manifest.malhas;
  if (!meta) return [];
  const response = await fetch(`${import.meta.env.BASE_URL}data/p01/${meta.arquivo}`);
  if (!response.ok) return [];
  const buffer = await response.arrayBuffer();
  return meta.itens.map((m) => ({
    id: m.id,
    nome: m.nome,
    cor: m.cor,
    volumeMl: m.volume_ml,
    areaCm2: m.area_cm2,
    positions: new Float32Array(buffer, m.pos_offset, m.n_vertices * 3),
    indices: new Uint32Array(buffer, m.idx_offset, m.n_indices),
  }));
};
