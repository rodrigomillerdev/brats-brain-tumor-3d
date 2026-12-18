import { ArrowUpRight, Box, Camera, Crosshair, Layers3, SlidersHorizontal, Upload } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { BentoCard } from "../components/Bento";
import { SectionHeader } from "../components/SectionHeader";

const RECURSOS: [LucideIcon, string, string][] = [
  [Layers3, "Cinco tipos de corte", "Ortogonal, oblíquo, caixa, keyhole e octante, com tampa colorida na face cortada."],
  [SlidersHorizontal, "Filtros em tempo real", "Gaussiano, mediana, Perona-Malik, unsharp, Sobel 3D, LoG e multi-Otsu num Web Worker."],
  [Box, "Quatro modos de render", "Volume (DVR), MIP, isosuperfície e malhas do tumor com edema translúcido."],
  [Upload, "Seus próprios exames", "Abra .nii, .nii.gz (com *_seg junto) ou uma pasta DICOM. Tudo é lido no navegador."],
  [Crosshair, "Cortes 2D sincronizados", "Axial, coronal e sagital com mira: clique num corte para mover os outros."],
  [Camera, "Câmeras e captura", "Vistas superior, anterior e lateral, foco na lesão e exportação em PNG."],
];

export const Studio3D = () => (
  <section id="estudio" className="scroll-mt-24 space-y-10">
    <SectionHeader title="Um laboratório de análise de imagens médicas no navegador." highlight={["laboratório"]}>
      A versão completa do visualizador: mais cortes, mais filtros e a opção de abrir os seus próprios arquivos NIfTI ou DICOM, sem enviar nada para servidor.
    </SectionHeader>

    <a
      href="estudio.html"
      aria-label="Abrir o laboratório 3D"
      className="group relative block overflow-hidden rounded-3xl border border-line bg-ink-900 outline-none focus-visible:ring-2 focus-visible:ring-signal"
    >
      <img
        src="img/estudio.png"
        alt="Laboratório 3D: ressonância cerebral com corte em octante mostrando edema, tumor realçante e necrose"
        width={1440}
        height={860}
        loading="lazy"
        className="block w-full transition-transform duration-700 ease-out group-hover:scale-[1.015]"
      />
      <div className="absolute inset-0 bg-gradient-to-t from-ink-950/85 via-transparent to-transparent" />
      <span className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded-full bg-bone-50 px-5 py-3 text-sm font-semibold text-ink-950 transition-transform duration-150 group-hover:scale-[1.03] sm:bottom-6 sm:left-6">
        <Box size={16} /> Abrir laboratório 3D <ArrowUpRight size={16} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </span>
    </a>

    <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
      {RECURSOS.map(([Icon, titulo, texto]) => (
        <BentoCard key={titulo} interactive className="flex gap-4">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-white/[0.04] text-bone-200 transition-colors duration-300 group-hover/bento:border-signal/40 group-hover/bento:text-signal">
            <Icon size={18} strokeWidth={1.75} />
          </span>
          <div>
            <h3 className="font-semibold text-bone-50">{titulo}</h3>
            <p className="mt-1 text-sm leading-relaxed text-bone-400">{texto}</p>
          </div>
        </BentoCard>
      ))}
    </div>
  </section>
);
