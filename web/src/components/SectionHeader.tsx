import type { ReactNode } from "react";
import { TextReveal } from "./TextReveal";

type Props = { title: string; highlight?: string[]; children?: ReactNode; action?: ReactNode };

/** Cabeçalho de seção: título grande à esquerda, texto de apoio e ação alinhados à base, sem colunas vazias. */
export const SectionHeader = ({ title, highlight, children, action }: Props) => (
  <header className="grid gap-5 lg:grid-cols-12 lg:items-end lg:gap-10">
    <TextReveal
      text={title}
      highlight={highlight}
      className="text-[clamp(2rem,4.4vw,3.7rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-bone-50 lg:col-span-7"
    />
    <div className="space-y-5 lg:col-span-5 lg:pb-1.5">
      {children && <p className="max-w-xl text-pretty leading-relaxed text-bone-300">{children}</p>}
      {action}
    </div>
  </header>
);
