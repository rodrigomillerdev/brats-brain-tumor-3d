import { cn } from "../../lib/cn";

/**
 * Marca do BraTS Project: o contorno de um cérebro desenhado com ângulos retos, um sulco interno
 * e o tronco encefálico saindo por baixo, no mesmo traço grosso de cantos suaves.
 */
export const LogoMark = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 48 48" aria-hidden className={cn("size-7", className)} fill="none" stroke="currentColor" strokeWidth="4.6" strokeLinejoin="round" strokeLinecap="round">
    <path d="M6.5 24 15 12.5h18L41.5 21l-6 9.5H28.5l1.5 7.5-8-7.5H14Z" />
    <path d="M15.5 23.5h8.5l3.5-4.5" />
  </svg>
);

export const Logo = ({ className }: { className?: string }) => (
  <span className={cn("inline-flex items-center gap-2", className)}>
    <LogoMark className="size-7 text-signal" />
    <span className="text-[15px] font-semibold tracking-tight text-bone-50">BraTS Project</span>
  </span>
);
