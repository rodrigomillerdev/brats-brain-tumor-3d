import { useRef } from "react";
import type { HTMLAttributes, PointerEvent, ReactNode } from "react";
import { cn } from "../lib/cn";

/** Grid de 12 colunas com fluxo denso: cards de tamanhos diferentes se encaixam sem buracos. */
export const BentoGrid = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cn("grid grid-flow-row-dense grid-cols-1 gap-3 sm:gap-4 md:grid-cols-6 lg:grid-cols-12", className)}>{children}</div>
);

type BentoCardProps = HTMLAttributes<HTMLDivElement> & {
  /** desliga o halo que segue o cursor (ex.: no card do canvas 3D) */
  plain?: boolean;
  interactive?: boolean;
};

/**
 * Card com cantos rounded-3xl, borda de 1px e um halo radial que segue o ponteiro.
 * O halo usa variáveis CSS atualizadas no pointermove, então não há re-render do React.
 */
export const BentoCard = ({ className, children, plain = false, interactive = false, ...rest }: BentoCardProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const track = (event: PointerEvent<HTMLDivElement>) => {
    const element = ref.current;
    if (!element || plain || event.pointerType === "touch") return;
    const rect = element.getBoundingClientRect();
    element.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    element.style.setProperty("--my", `${event.clientY - rect.top}px`);
  };

  return (
    <div
      ref={ref}
      onPointerMove={track}
      className={cn(
        "bento group/bento relative isolate overflow-hidden rounded-3xl border border-line bg-ink-900/80 p-5 sm:p-6",
        "transition-[border-color,transform,box-shadow] duration-300 ease-out",
        interactive && "hover:-translate-y-0.5 hover:border-white/15 hover:shadow-[0_24px_60px_-30px_rgba(142,240,200,0.25)]",
        !plain && "bento-glow",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
};
