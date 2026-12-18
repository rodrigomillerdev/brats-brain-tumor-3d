import { useRef } from "react";
import { TextReveal } from "../components/TextReveal";
import { ScrollTrigger, gsap, useGSAP } from "../lib/motion";

const STEPS = [
  ["Ingestão", "NIfTI (BraTS), série DICOM ordenada por posição física ou fantoma com ruído Rician."],
  ["N4ITK", "Campo de viés removido no sinal bruto, antes de qualquer normalização."],
  ["Normalização", "Percentis 0,5–99,5 só dentro do cérebro. Rótulos nunca entram aqui."],
  ["Ruído", "Non-Local Means e Perona-Malik 3D, com γ ≤ 1/6 para estabilidade."],
  ["Realce", "CLAHE em blocos 3D, aplicado depois da redução de ruído."],
  ["Bordas", "Sobel, Scharr, LoG, Canny e LBP sobre a mesma base."],
  ["Divergência", "Postos percentis, consenso, desvio e bordas contestadas."],
  ["Exportação", "uint8 z-y-x + manifesto JSON, prontos para Data3DTexture."],
];

/** Distância do topo da lista até o centro do marcador de cada passo (o marcador fica a 24px do topo do cartão). */
const MARKER_OFFSET = 24;

export const Pipeline = () => {
  const rootRef = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const list = rootRef.current?.querySelector<HTMLElement>("[data-steps]");
      const fill = rootRef.current?.querySelector<HTMLElement>("[data-progress]");
      const head = rootRef.current?.querySelector<HTMLElement>("[data-head]");
      const steps = gsap.utils.toArray<HTMLElement>("[data-step]", rootRef.current);
      if (!list || !fill || !head || !steps.length) return;

      // A linha vai do marcador do primeiro passo ao do último; a "cabeça" luminosa segue a rolagem
      // e cada passo acende quando ela o alcança. quickTo suaviza sem acumular tweens.
      const geometry = { first: 0, last: 0 };
      const measure = () => {
        geometry.first = steps[0].offsetTop + MARKER_OFFSET;
        geometry.last = steps[steps.length - 1].offsetTop + MARKER_OFFSET;
        gsap.set([fill, head], { top: geometry.first });
        gsap.set(fill, { height: geometry.last - geometry.first });
      };
      measure();
      gsap.set(fill, { scaleY: 0 });
      const fillTo = gsap.quickTo(fill, "scaleY", { duration: 0.35, ease: "power3.out" });
      const headTo = gsap.quickTo(head, "y", { duration: 0.35, ease: "power3.out" });

      const update = (progress: number) => {
        const length = geometry.last - geometry.first;
        fillTo(progress);
        headTo(progress * length);
        const reached = geometry.first + progress * length + 2;
        steps.forEach((step) => {
          step.dataset.active = String(step.offsetTop + MARKER_OFFSET <= reached);
        });
      };

      ScrollTrigger.create({
        trigger: list,
        start: () => `top+=${geometry.first} 55%`,
        // clamp: o Método é a última seção, então a página pode acabar antes de o passo 8 chegar a 55%
        // da tela; assim a linha completa no fim da rolagem possível.
        end: () => `clamp(top+=${geometry.last} 55%)`,
        onRefreshInit: measure,
        onUpdate: (self) => update(self.progress),
        onRefresh: (self) => update(self.progress),
      });
    },
    { scope: rootRef },
  );

  return (
    <section ref={rootRef} id="metodo" className="grid scroll-mt-24 gap-10 lg:grid-cols-12 lg:gap-12">
      <div className="space-y-5 lg:sticky lg:top-32 lg:col-span-5 lg:self-start">
        <TextReveal text="A ordem dos filtros é uma decisão clínica." highlight={["ordem"]} className="text-[clamp(2rem,4.4vw,3.7rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-bone-50" />
        <p className="max-w-md text-pretty leading-relaxed text-bone-300">
          CLAHE antes do NLM amplifica ruído. Normalizar antes do N4 quebra o modelo multiplicativo. Cada célula do notebook explica o que faz, por que e o que esperar.
        </p>
      </div>

      <ol data-steps className="relative list-none space-y-3 pl-10 lg:col-span-7">
        <span aria-hidden className="absolute top-6 bottom-6 left-[15px] w-px bg-line" />
        <span aria-hidden data-progress className="absolute left-[15px] w-px origin-top bg-gradient-to-b from-signal/40 to-signal" />
        <span aria-hidden data-head className="absolute left-[11px] -mt-1 size-[9px] rounded-full bg-signal shadow-[0_0_0_4px_rgba(142,240,200,0.15),0_0_18px_4px_rgba(142,240,200,0.55)]" />

        {STEPS.map(([title, body], i) => (
          <li
            key={title}
            data-step
            data-active="false"
            className="group/step relative rounded-3xl border border-line bg-ink-900/40 p-5 transition-[background-color,border-color,opacity,transform] duration-500 data-[active=false]:opacity-45 data-[active=true]:border-signal/25 data-[active=true]:bg-ink-900/80 lg:data-[active=false]:translate-x-2"
          >
            <span className="absolute top-[13px] -left-[36px] grid size-[22px] place-items-center rounded-full border border-line bg-ink-950 font-mono text-[9px] tabular-nums text-bone-400 transition-colors duration-500 group-data-[active=true]/step:border-signal group-data-[active=true]/step:bg-signal group-data-[active=true]/step:text-ink-950">
              {String(i + 1).padStart(2, "0")}
            </span>
            <p className="font-semibold text-bone-50">{title}</p>
            <p className="mt-1 text-sm text-bone-400">{body}</p>
          </li>
        ))}
      </ol>
    </section>
  );
};
