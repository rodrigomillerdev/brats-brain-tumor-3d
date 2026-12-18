import { Fragment, useRef } from "react";
import type { ElementType } from "react";
import { DURATION, EASE_OUT, gsap, prefersReducedMotion, useGSAP } from "../lib/motion";
import { cn } from "../lib/cn";

type Props = {
  text: string;
  as?: ElementType;
  className?: string;
  /** palavras destacadas (recebem a cor de acento) */
  highlight?: string[];
  delay?: number;
  stagger?: number;
  /** "load" anima ao montar; "scroll" anima ao entrar na viewport */
  trigger?: "load" | "scroll";
};

/**
 * Revelação por máscara: cada palavra fica num wrapper com overflow oculto e sobe de 110%.
 * O texto completo continua no DOM (aria-label no pai), então leitores de tela leem a frase inteira.
 */
export const TextReveal = ({ text, as: Tag = "h2", className, highlight = [], delay = 0, stagger = 0.05, trigger = "scroll" }: Props) => {
  const rootRef = useRef<HTMLElement>(null);
  const words = text.split(" ");

  useGSAP(
    () => {
      const targets = rootRef.current?.querySelectorAll<HTMLElement>("[data-word]");
      if (!targets?.length || prefersReducedMotion()) return;
      gsap.set(targets, { yPercent: 115, rotate: 4, opacity: 0 });
      const play = () => gsap.to(targets, { yPercent: 0, rotate: 0, opacity: 1, duration: DURATION.slow, ease: EASE_OUT, stagger, delay });
      if (trigger === "load" || !rootRef.current) {
        play();
        return;
      }
      // IntersectionObserver em vez de ScrollTrigger: observa o elemento de verdade, então não depende
      // de posições medidas antes de o visualizador e o cérebro carregarem (que mudam a altura da página).
      // Se o título já ficou acima da tela (pulo por âncora), revela também.
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting || entry.boundingClientRect.top < 0) {
            play();
            observer.disconnect();
          }
        },
        { rootMargin: "0px 0px -10% 0px" },
      );
      observer.observe(rootRef.current);
      return () => observer.disconnect();
    },
    { scope: rootRef },
  );

  return (
    <Tag ref={rootRef} aria-label={text} className={cn("text-balance", className)}>
      {words.map((word, index) => (
        <Fragment key={`${word}-${index}`}>
          <span aria-hidden className="inline-block overflow-hidden pb-[0.12em] align-bottom -mb-[0.12em]">
            <span data-word className={cn("inline-block will-change-transform", highlight.includes(word) && "text-signal")}>
              {word}
            </span>
          </span>
          {/* o espaço fica fora do inline-block, senão o navegador o descarta */}
          {index < words.length - 1 && " "}
        </Fragment>
      ))}
    </Tag>
  );
};
