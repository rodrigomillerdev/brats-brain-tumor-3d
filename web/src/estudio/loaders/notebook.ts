import { loadMeshes } from "../../lib/meshes";
import { loadManifest, loadVolume, type LoadedManifest } from "../../lib/volume";
import type { MeshData, StudioVolume } from "../types";

export type NotebookBundle = { volume: StudioVolume; manifest: LoadedManifest; meshes: MeshData[] };

/** Carrega o caso exportado pelo Notebook 1 (ou o fallback do navegador) no formato do Estúdio. */
export const loadNotebookCase = async (): Promise<NotebookBundle> => {
  const manifest = await loadManifest();
  const [data, labels] = await Promise.all([
    loadVolume(manifest, "original"),
    loadVolume(manifest, "labels").catch(() => null),
  ]);
  const [nz, ny, nx] = manifest.forma;
  const [cz, cy, cx] = manifest.centro_lesao;
  const meshes = await loadMeshes(manifest).catch(() => []);

  return {
    manifest,
    meshes,
    volume: {
      name: manifest.fonte,
      source: manifest.origem === "notebook" ? "notebook" : "fallback",
      forma: manifest.forma,
      spacing: manifest.spacing_mm,
      data,
      labels,
      center: [cz / (nz - 1), cy / (ny - 1), cx / (nx - 1)],
      info: [
        ["fonte", manifest.fonte],
        ["grade", `${nx}×${ny}×${nz}`],
        ["voxel (mm)", [...manifest.spacing_mm].reverse().map((s) => s.toFixed(2)).join(" × ")],
        ["gerado em", manifest.origem === "notebook" ? new Date(manifest.gerado_em).toLocaleString("pt-BR") : "no navegador"],
        ["filtros do notebook", String(manifest.volumes.length)],
        ["malhas 3D", meshes.length ? meshes.map((m) => m.nome).join(", ") : "—"],
      ],
    },
  };
};

