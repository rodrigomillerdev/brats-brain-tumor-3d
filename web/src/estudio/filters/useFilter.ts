import { useEffect, useRef, useState } from "react";
import type { FilterResponse } from "./defs";
import type { StudioVolume } from "../types";

export type FilterChoice = { kind: "browser"; id: string; params: Record<string, number> } | { kind: "notebook"; id: string };

type Result = { data: Uint8Array | null; busy: boolean; progress: number; ms: number | null; note?: string; error?: string };

/**
 * Aplica o filtro escolhido sobre o volume base. Filtros do navegador rodam no Web Worker
 * (com debounce para não recalcular a cada passo do slider); os do notebook vêm de `loadNotebook`.
 * Resultados ficam em cache por (volume, filtro, parâmetros).
 */
export const useFilter = (
  volume: StudioVolume | null,
  choice: FilterChoice,
  loadNotebook: (id: string) => Promise<Uint8Array>,
): Result => {
  const workerRef = useRef<Worker | null>(null);
  const cache = useRef(new Map<string, Uint8Array>());
  const requestId = useRef(0);
  const [result, setResult] = useState<Result>({ data: null, busy: false, progress: 0, ms: null });

  useEffect(() => {
    const worker = new Worker(new URL("./filters.worker.ts", import.meta.url), { type: "module" });
    workerRef.current = worker;
    return () => worker.terminate();
  }, []);

  // Volume novo → cache novo
  useEffect(() => {
    cache.current.clear();
  }, [volume]);

  const key = volume ? `${volume.name}|${choice.kind}|${choice.id}|${choice.kind === "browser" ? JSON.stringify(choice.params) : ""}` : "";

  useEffect(() => {
    if (!volume) return;
    const cached = cache.current.get(key);
    if (cached) {
      setResult({ data: cached, busy: false, progress: 1, ms: 0 });
      return;
    }
    if (choice.kind === "browser" && choice.id === "original") {
      setResult({ data: volume.data, busy: false, progress: 1, ms: 0 });
      return;
    }

    const id = ++requestId.current;
    setResult((r) => ({ ...r, busy: true, progress: 0, error: undefined }));

    if (choice.kind === "notebook") {
      const start = performance.now();
      loadNotebook(choice.id)
        .then((data) => {
          if (id !== requestId.current) return;
          cache.current.set(key, data);
          setResult({ data, busy: false, progress: 1, ms: performance.now() - start, note: "pré-calculado no notebook" });
        })
        .catch((e: Error) => id === requestId.current && setResult((r) => ({ ...r, busy: false, error: e.message })));
      return;
    }

    const worker = workerRef.current;
    if (!worker) return;
    const timer = window.setTimeout(() => {
      const onMessage = (event: MessageEvent<FilterResponse>) => {
        const message = event.data;
        if (message.id !== id) return;
        if (message.type === "progress") {
          setResult((r) => ({ ...r, progress: message.value }));
          return;
        }
        worker.removeEventListener("message", onMessage);
        if (id !== requestId.current) return;
        if (message.type === "error") {
          setResult((r) => ({ ...r, busy: false, error: message.message }));
          return;
        }
        cache.current.set(key, message.data);
        setResult({ data: message.data, busy: false, progress: 1, ms: message.ms, note: message.note });
      };
      worker.addEventListener("message", onMessage);
      // Envia uma cópia: o volume base continua disponível na thread principal
      worker.postMessage({ id, filter: choice.id, params: choice.params, data: volume.data.slice(), forma: volume.forma, spacing: volume.spacing });
    }, 220);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return result;
};
