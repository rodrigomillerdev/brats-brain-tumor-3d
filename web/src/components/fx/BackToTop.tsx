import { AnimatePresence, motion, useMotionValueEvent, useScroll, useSpring } from "motion/react";
import { ArrowUp } from "lucide-react";
import { useState } from "react";
import { getLenis } from "../../lib/motion";

const R = 21;

/** Botão "voltar ao topo" com anel que mostra o quanto da página já foi lido. */
export const BackToTop = () => {
  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 160, damping: 30 });
  const [visible, setVisible] = useState(false);
  const [pct, setPct] = useState(0);
  useMotionValueEvent(scrollYProgress, "change", (v) => {
    setVisible(v > 0.08);
    setPct(Math.round(v * 100));
  });

  const toTop = () => {
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(0, { duration: 1.4 });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.button
          type="button"
          onClick={toTop}
          aria-label={`Voltar ao topo (${pct}% lido)`}
          title="Voltar ao topo"
          initial={{ opacity: 0, scale: 0.6, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.6, y: 16 }}
          whileHover={{ scale: 1.08 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: "spring", stiffness: 420, damping: 26 }}
          className="group fixed right-4 bottom-4 z-50 grid size-12 place-items-center rounded-full border border-line bg-ink-900/85 text-bone-100 shadow-[0_12px_40px_-12px_rgba(0,0,0,0.8)] outline-none backdrop-blur-xl focus-visible:ring-2 focus-visible:ring-signal sm:right-6 sm:bottom-6"
        >
          <svg viewBox="0 0 48 48" aria-hidden className="absolute inset-0 size-full -rotate-90">
            <circle cx="24" cy="24" r={R} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="2" />
            <motion.circle cx="24" cy="24" r={R} fill="none" stroke="var(--color-signal)" strokeWidth="2" strokeLinecap="round" style={{ pathLength: progress }} />
          </svg>
          <ArrowUp size={18} className="relative transition-transform duration-300 group-hover:-translate-y-0.5" />
          <span className="pointer-events-none absolute right-full mr-3 rounded-full border border-line bg-ink-900/90 px-2.5 py-1 font-mono text-[10px] tabular-nums whitespace-nowrap text-bone-300 opacity-0 backdrop-blur transition-opacity duration-200 group-hover:opacity-100">
            {pct}% lido
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
};
