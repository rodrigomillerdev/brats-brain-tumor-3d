import { useEffect, useRef } from "react";
import { gsap, prefersReducedMotion, ScrollTrigger } from "../lib/motion";
import { cn, formatNumber } from "../lib/cn";

type Props = {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
};

/**
 * Contador que sobe ao entrar na viewport. Escreve direto no textContent (sem re-render por quadro)
 * e, se o valor mudar depois (ex.: manifesto chegou), anima do valor atual até o novo.
 */
export const ScrollCounter = ({ value, decimals = 0, prefix = "", suffix = "", duration = 1.6, className }: Props) => {
  const ref = useRef<HTMLSpanElement>(null);
  const state = useRef({ current: 0, seen: false });

  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const render = () => {
      element.textContent = `${prefix}${formatNumber(state.current.current, decimals)}${suffix}`;
    };

    if (prefersReducedMotion()) {
      state.current.current = value;
      render();
      return;
    }

    const animate = () =>
      gsap.to(state.current, { current: value, duration, ease: "power3.out", onUpdate: render, overwrite: true });

    if (state.current.seen) {
      const tween = animate();
      return () => {
        tween.kill();
      };
    }

    render();
    const trigger = ScrollTrigger.create({
      trigger: element,
      start: "top 92%",
      once: true,
      onEnter: () => {
        state.current.seen = true;
        animate();
      },
    });
    return () => trigger.kill();
  }, [decimals, duration, prefix, suffix, value]);

  return (
    <span ref={ref} className={cn("tabular-nums", className)} aria-label={`${prefix}${formatNumber(value, decimals)}${suffix}`}>
      {prefix}
      {formatNumber(0, decimals)}
      {suffix}
    </span>
  );
};
