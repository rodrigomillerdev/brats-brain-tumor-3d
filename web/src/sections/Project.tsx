import { motion } from "motion/react";
import { Activity, Boxes, FileScan, GitCompareArrows, Ruler, SlidersHorizontal } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { BentoCard, BentoGrid } from "../components/Bento";
import { ScrollCounter } from "../components/ScrollCounter";
import { SectionHeader } from "../components/SectionHeader";
import { cn, formatNumber } from "../lib/cn";
import type { LoadedManifest } from "../lib/volume";

type Etapa = { icon: LucideIcon; titulo: string; texto: string; itens: string[]; span: string };

const ETAPAS: Etapa[] = [
  {
    icon: FileScan,
    titulo: "Leitura do exame",
    texto: "Caso BraTS20_Training_001 lido em NIfTI com as quatro sequências e a segmentação dos especialistas. O mesmo volume foi exportado como série DICOM para provar a ida e volta entre formatos.",
    itens: ["NIfTI .nii", "série DICOM", "T1 · T1ce · T2 · FLAIR"],
    span: "md:col-span-3 lg:col-span-4",
  },
  {
    icon: Activity,
    titulo: "Correção e normalização",
    texto: "Campo de viés removido com N4ITK no sinal bruto, depois normalização por percentis só dentro do cérebro. A ordem importa: normalizar antes do N4 quebra o modelo multiplicativo.",
    itens: ["N4ITK", "percentis 0,5–99,5", "máscara do cérebro"],
    span: "md:col-span-3 lg:col-span-4",
  },
  {
    icon: SlidersHorizontal,
    titulo: "Dez filtros 3D",
    texto: "Redução de ruído (Non-Local Means, Perona-Malik), realce (CLAHE 3D) e bordas (Sobel, Scharr, LoG, Canny, LBP), todos sobre a mesma base e com SNR, CNR, Dice e tempo medidos.",
    itens: ["NLM", "Perona-Malik", "CLAHE 3D", "Sobel · Canny · LoG"],
    span: "md:col-span-6 lg:col-span-4",
  },
  {
    icon: GitCompareArrows,
    titulo: "Mapa de divergência",
    texto: "Onde os detectores de borda discordam, a leitura da imagem é frágil. O mapa mostra que essas bordas contestadas se concentram justamente na fronteira do tumor.",
    itens: ["consenso de borda", "bordas contestadas", "Spearman entre filtros"],
    span: "md:col-span-3 lg:col-span-6",
  },
  {
    icon: Boxes,
    titulo: "Malhas 3D e exportação",
    texto: "Marching cubes para cérebro, edema, tumor realçante e necrose. Volumes uint8 e malhas binárias exportados para o laboratório 3D deste site.",
    itens: ["marching cubes", "uint8 z-y-x", "manifesto JSON"],
    span: "md:col-span-3 lg:col-span-6",
  },
];

export const Project = ({ manifest }: { manifest: LoadedManifest | null }) => {
  const malhas = manifest?.malhas?.itens ?? [];
  const tumor = malhas.filter((m) => m.id !== "cerebro");
  const total = tumor.reduce((t, m) => t + m.volume_ml, 0);
  const cerebro = malhas.find((m) => m.id === "cerebro")?.volume_ml ?? 0;
  const regioes = new Map((manifest?.divergencia_regioes ?? []).map((r) => [r.regiao, r]));
  const fronteira = regioes.get("fronteira da lesão")?.["% bordas contestadas"];
  const interior = regioes.get("interior homogêneo")?.["% bordas contestadas"];

  return (
    <section id="projeto" className="scroll-mt-24 space-y-10">
      <SectionHeader title="O que foi feito com a ressonância, etapa por etapa." highlight={["etapa"]}>
        Tudo foi feito num Jupyter Notebook reprodutível, com semente fixa e explicação em cada célula. Este site desenha exatamente o que o notebook exportou.
      </SectionHeader>

      <BentoGrid>
        {/* Volumetria do tumor */}
        <BentoCard className="flex flex-col gap-6 md:col-span-6 lg:col-span-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="flex items-center gap-2 text-sm text-bone-300">
                <Ruler size={16} className="text-signal" /> Volumetria do tumor
              </p>
              <p className="mt-3 text-[clamp(2.6rem,6vw,4.4rem)] leading-none font-semibold tracking-tight text-bone-50">
                <ScrollCounter value={total} decimals={0} suffix=" mL" />
              </p>
              <p className="mt-2 text-sm text-bone-400">
                {cerebro ? `${formatNumber((total / cerebro) * 100, 1)}% do volume cerebral (${formatNumber(cerebro, 0)} mL)` : "volume total das sub-regiões"}
              </p>
            </div>
          </div>
          <div className="mt-auto space-y-4">
            <div className="flex h-3 overflow-hidden rounded-full bg-white/[0.05]">
              {tumor.map((m, i) => (
                <motion.span
                  key={m.id}
                  initial={{ width: 0 }}
                  whileInView={{ width: `${(m.volume_ml / (total || 1)) * 100}%` }}
                  viewport={{ once: true }}
                  transition={{ duration: 1, ease: [0.16, 1, 0.3, 1], delay: 0.15 * i }}
                  className="h-full border-r-2 border-ink-900 last:border-r-0"
                  style={{ background: m.cor }}
                />
              ))}
            </div>
            <ul className="grid gap-3 sm:grid-cols-3">
              {tumor.map((m) => (
                <li key={m.id} className="rounded-2xl border border-line bg-white/[0.02] p-3">
                  <p className="flex items-center gap-2 text-xs text-bone-300">
                    <span className="size-2 rounded-full" style={{ background: m.cor }} />
                    {m.nome}
                  </p>
                  <p className="mt-1 font-mono text-lg tabular-nums text-bone-50">{formatNumber(m.volume_ml, 1)} mL</p>
                  <p className="font-mono text-[11px] tabular-nums text-bone-500">{formatNumber(m.area_cm2, 0)} cm² de superfície</p>
                </li>
              ))}
            </ul>
          </div>
        </BentoCard>

        {/* Resultado principal */}
        <BentoCard className="flex flex-col gap-4 md:col-span-6 lg:col-span-5">
          <p className="flex items-center gap-2 text-sm text-bone-300">
            <GitCompareArrows size={16} className="text-signal" /> Principal achado
          </p>
          <p className="text-pretty text-xl leading-snug font-semibold tracking-tight text-bone-50">
            As bordas contestadas são muito mais frequentes na fronteira do tumor do que no tecido homogêneo.
          </p>
          <div className="mt-auto grid grid-cols-2 gap-4 border-t border-line pt-5">
            <div>
              <p className="text-[clamp(1.8rem,3vw,2.4rem)] leading-none font-semibold text-signal">
                {fronteira === undefined ? "—" : <ScrollCounter value={fronteira} decimals={1} suffix="%" />}
              </p>
              <p className="mt-1.5 text-xs text-bone-400">na fronteira da lesão</p>
            </div>
            <div>
              <p className="text-[clamp(1.8rem,3vw,2.4rem)] leading-none font-semibold text-bone-50">
                {interior === undefined ? "—" : <ScrollCounter value={interior} decimals={1} suffix="%" />}
              </p>
              <p className="mt-1.5 text-xs text-bone-400">no interior homogêneo</p>
            </div>
          </div>
        </BentoCard>

        {/* Etapas */}
        {ETAPAS.map((e, i) => (
          <motion.div
            key={e.titulo}
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.2 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1], delay: (i % 3) * 0.08 }}
            className={cn("col-span-1", e.span)}
          >
            <BentoCard interactive className="flex h-full flex-col gap-5">
              <div className="flex items-start justify-between">
                <span className="grid size-11 place-items-center rounded-2xl border border-line bg-white/[0.04] text-bone-200 transition-colors duration-300 group-hover/bento:border-signal/40 group-hover/bento:text-signal">
                  <e.icon size={20} strokeWidth={1.75} />
                </span>
                <span className="font-mono text-sm tabular-nums text-bone-500">{String(i + 1).padStart(2, "0")}</span>
              </div>
              <div className="space-y-2">
                <h3 className="text-lg font-semibold tracking-tight text-bone-50">{e.titulo}</h3>
                <p className="text-pretty text-sm leading-relaxed text-bone-400">{e.texto}</p>
              </div>
              <ul className="mt-auto flex flex-wrap gap-1.5">
                {e.itens.map((it) => (
                  <li key={it} className="rounded-full bg-white/[0.05] px-2.5 py-1 text-[11px] text-bone-300">
                    {it}
                  </li>
                ))}
              </ul>
            </BentoCard>
          </motion.div>
        ))}
      </BentoGrid>
    </section>
  );
};
