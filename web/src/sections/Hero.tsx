import { useRef } from "react";
import { ArrowDownRight, Box } from "lucide-react";
import { TextReveal } from "../components/TextReveal";
import { ScrollCounter } from "../components/ScrollCounter";
import { BrainHero } from "../components/brain/BrainHero";
import { gsap, prefersReducedMotion, useGSAP } from "../lib/motion";
import type { LoadedManifest } from "../lib/volume";

export const Hero = ({ manifest }: { manifest: LoadedManifest | null }) => {
  const rootRef = useRef<HTMLElement>(null);
  const malhas = manifest?.malhas?.itens ?? [];
  const tumorMl = malhas.filter((m) => m.id !== "cerebro").reduce((total, m) => total + m.volume_ml, 0);
  const bestAuroc = manifest?.metricas.reduce((best, m) => Math.max(best, m.auroc_borda), 0) ?? 0;

  useGSAP(
    () => {
      if (prefersReducedMotion()) return;
      gsap.from("[data-hero-fade]", { opacity: 0, y: 24, duration: 1, ease: "expo.out", stagger: 0.08, delay: 0.45 });
      // ao rolar, o texto sobe um pouco mais rápido que a página (parallax leve)
      gsap.to("[data-hero-copy]", { yPercent: -12, opacity: 0.35, ease: "none", scrollTrigger: { trigger: rootRef.current, start: "top top", end: "bottom top", scrub: true } });
    },
    { scope: rootRef },
  );

  return (
    <section ref={rootRef} className="relative isolate overflow-x-clip pt-28 sm:pt-32 lg:pt-36">
      <div className="grid items-center gap-6 lg:grid-cols-12 lg:gap-4">
        <div data-hero-copy className="space-y-7 lg:col-span-6">
          <TextReveal
            as="h1"
            trigger="load"
            delay={0.1}
            stagger={0.06}
            text="Tumor cerebral em 3D, do NIfTI ao laboratório."
            highlight={["3D,"]}
            className="text-[clamp(2.5rem,5.6vw,5.2rem)] font-semibold leading-[0.98] tracking-[-0.045em] text-bone-50"
          />
          <p data-hero-fade className="max-w-lg text-pretty text-lg leading-relaxed text-bone-300">
            Uma ressonância real do BraTS 2020 processada de ponta a ponta: correção de viés, dez filtros 3D, mapa de divergência, volumetria e malhas do tumor, tudo explorável no navegador.
          </p>
          <div data-hero-fade className="flex flex-wrap gap-3">
            <a href="estudio.html" className="group inline-flex items-center gap-2 rounded-full bg-bone-50 px-5 py-3 text-sm font-semibold text-ink-950 outline-none transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal focus-visible:ring-offset-2 focus-visible:ring-offset-ink-950">
              <Box size={16} className="transition-transform duration-300 group-hover:rotate-12" /> Abrir laboratório 3D
            </a>
            <a href="#projeto" className="group inline-flex items-center gap-2 rounded-full border border-line px-5 py-3 text-sm text-bone-100 outline-none transition-[background-color,border-color,transform] duration-150 hover:border-white/20 hover:bg-white/[0.05] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal">
              Ver o que foi feito <ArrowDownRight size={16} className="transition-transform duration-200 group-hover:translate-x-0.5 group-hover:translate-y-0.5" />
            </a>
          </div>
        </div>

        <BrainHero manifest={manifest} className="-mx-4 -mt-4 aspect-square max-h-[78vh] sm:mx-0 lg:col-span-6 lg:-mr-6 lg:mt-0" />
      </div>

      <dl data-hero-fade className="mt-8 grid grid-cols-2 gap-px overflow-hidden rounded-3xl border border-line bg-line sm:grid-cols-4 lg:mt-10">
        {[
          { label: "mL de tumor segmentado", value: tumorMl, decimals: 0 },
          { label: "mapas 3D exportados", value: manifest?.volumes.length ?? 0, decimals: 0 },
          { label: "sequências de RM", value: 4, decimals: 0 },
          { label: "melhor AUROC de borda", value: bestAuroc, decimals: 3 },
        ].map((stat) => (
          <div key={stat.label} className="bg-ink-950 p-5 transition-colors duration-300 hover:bg-ink-900 sm:p-6">
            <dd className="text-[clamp(1.8rem,3.6vw,2.8rem)] font-semibold leading-none tracking-tight text-bone-50">
              <ScrollCounter value={stat.value} decimals={stat.decimals} />
            </dd>
            <dt className="mt-2 text-xs text-bone-400">{stat.label}</dt>
          </div>
        ))}
      </dl>
    </section>
  );
};
