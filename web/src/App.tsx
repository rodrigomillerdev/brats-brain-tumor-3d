import { useEffect, useState } from "react";
import { AnimatePresence, motion, useScroll, useSpring } from "motion/react";
import { ArrowRight, ArrowUpRight, Menu, X } from "lucide-react";
import { GithubLogoIcon } from "@phosphor-icons/react";
import { ScrollTrigger, getLenis, useLenis } from "./lib/motion";
import { LogoMark } from "./components/brand/Logo";
import { loadManifest, type LoadedManifest } from "./lib/volume";
import { Hero } from "./sections/Hero";
import { Project } from "./sections/Project";
import { VolumeLab } from "./sections/VolumeLab";
import { Studio3D } from "./sections/Studio3D";
import { Pipeline } from "./sections/Pipeline";
import { BackToTop } from "./components/fx/BackToTop";
import { NAV, SITE } from "./data/site";

export const App = () => {
  useLenis();
  const [manifest, setManifest] = useState<LoadedManifest | null>(null);
  useEffect(() => {
    loadManifest().then(setManifest);
  }, []);

  // Seções que carregam dados depois (visualizador, malhas) mudam a altura da página:
  // recalcula as posições do ScrollTrigger quando isso acontece.
  useEffect(() => {
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => ScrollTrigger.refresh(), 150);
    });
    observer.observe(document.body);
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, []);

  const { scrollYProgress } = useScroll();
  const progress = useSpring(scrollYProgress, { stiffness: 140, damping: 30 });

  return (
    <>
      <motion.div aria-hidden className="fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-signal" style={{ scaleX: progress }} />
      <a href="#conteudo" className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-full focus:bg-bone-50 focus:px-4 focus:py-2 focus:text-ink-950">
        Pular para o conteúdo
      </a>

      <Header />

      <main id="conteudo" className="mx-auto max-w-7xl space-y-24 px-4 pb-20 sm:px-6 lg:space-y-32 lg:px-8">
        <div id="topo">
          <Hero manifest={manifest} />
        </div>
        <Project manifest={manifest} />
        <VolumeLab manifest={manifest} />
        <Studio3D />
        <Pipeline />
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 text-xs text-bone-500 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div className="space-y-1.5">
            <p className="flex items-center gap-2 font-semibold text-bone-300"><LogoMark className="size-5 text-signal" /> {SITE.nome} · {SITE.slogan}</p>
            <p>Uso educacional e de pesquisa. Nenhuma visualização aqui serve para diagnóstico.</p>
            <p>Dados: BraTS 2020 (Menze et al., 2015; Bakas et al., 2017).</p>
          </div>
          <a
            href={SITE.github}
            target="_blank"
            rel="noreferrer"
            className="group inline-flex w-fit items-center gap-2.5 rounded-full border border-line py-1.5 pr-4 pl-1.5 text-bone-300 outline-none transition-[border-color,color] hover:border-white/20 hover:text-bone-50 focus-visible:ring-2 focus-visible:ring-signal"
          >
            <span className="grid size-7 place-items-center rounded-full bg-white/[0.06] transition-transform duration-300 group-hover:rotate-[-12deg]">
              <GithubLogoIcon size={16} weight="fill" />
            </span>
            Desenvolvido por <span className="font-semibold text-bone-50">{SITE.autor}</span>
          </a>
        </div>
      </footer>

      <BackToTop />
    </>
  );
};

const Header = () => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const close = () => window.innerWidth >= 768 && setOpen(false);
    window.addEventListener("resize", close);
    return () => window.removeEventListener("resize", close);
  }, []);

  // com o menu aberto a página não rola por baixo; Esc fecha
  useEffect(() => {
    const lenis = getLenis();
    if (open) lenis?.stop();
    else lenis?.start();
    document.documentElement.style.overflow = open ? "hidden" : "";
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <header className="fixed inset-x-0 top-4 z-40 px-4">
      <nav aria-label="Principal" className="relative z-10 mx-auto flex max-w-6xl items-center justify-between gap-4 rounded-full border border-line bg-ink-950/70 py-2 pr-2 pl-4 backdrop-blur-xl">
        <a href="#topo" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-full font-semibold tracking-tight text-bone-50 outline-none focus-visible:ring-2 focus-visible:ring-signal">
          <LogoMark className="size-7 text-signal" />
          {SITE.nome}
        </a>
        <div className="hidden items-center gap-1 md:flex">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className="rounded-full px-3.5 py-1.5 text-[13px] text-bone-300 outline-none transition-colors duration-150 hover:bg-white/[0.06] hover:text-bone-50 focus-visible:ring-2 focus-visible:ring-signal/70">
              {item.label}
            </a>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <a href="estudio.html" className="hidden items-center gap-1.5 rounded-full bg-bone-50 px-4 py-2 text-[13px] font-semibold text-ink-950 outline-none transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal sm:inline-flex">
            Laboratório 3D <ArrowUpRight size={14} />
          </a>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="menu-movel"
            aria-label={open ? "Fechar menu" : "Abrir menu"}
            className="relative grid size-10 place-items-center rounded-full border border-line text-bone-100 outline-none active:scale-95 focus-visible:ring-2 focus-visible:ring-signal md:hidden"
          >
            <AnimatePresence initial={false} mode="popLayout">
              <motion.span
                key={open ? "x" : "menu"}
                initial={{ opacity: 0, rotate: -45, scale: 0.6 }}
                animate={{ opacity: 1, rotate: 0, scale: 1 }}
                exit={{ opacity: 0, rotate: 45, scale: 0.6 }}
                transition={{ duration: 0.2 }}
              >
                {open ? <X size={18} /> : <Menu size={18} />}
              </motion.span>
            </AnimatePresence>
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open && (
          <motion.div
            id="menu-movel"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            initial={{ clipPath: "circle(0% at calc(100% - 44px) 36px)" }}
            animate={{ clipPath: "circle(150% at calc(100% - 44px) 36px)" }}
            exit={{ clipPath: "circle(0% at calc(100% - 44px) 36px)" }}
            transition={{ duration: 0.55, ease: [0.76, 0, 0.24, 1] }}
            className="fixed inset-0 flex flex-col bg-ink-950 px-6 pt-28 pb-8 md:hidden"
          >
            <div aria-hidden className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-[radial-gradient(closest-side,rgba(142,240,200,0.18),transparent)] blur-2xl" />
            <ul className="space-y-1">
              {NAV.map((item, i) => (
                <motion.li
                  key={item.href}
                  initial={{ opacity: 0, y: 28 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 12, transition: { duration: 0.15 } }}
                  transition={{ delay: 0.18 + i * 0.06, duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                >
                  <a
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="group flex items-baseline gap-4 border-b border-line py-4 text-[clamp(1.6rem,8vw,2.6rem)] leading-tight font-semibold tracking-tight text-bone-50 outline-none active:text-signal focus-visible:text-signal"
                  >
                    <span className="font-mono text-xs tabular-nums text-bone-500">{String(i + 1).padStart(2, "0")}</span>
                    {item.label}
                    <ArrowRight size={22} className="ml-auto self-center text-bone-500 transition-transform group-active:translate-x-1" />
                  </a>
                </motion.li>
              ))}
            </ul>
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ delay: 0.45, duration: 0.5 }}
              className="mt-auto space-y-4"
            >
              <a href="estudio.html" className="flex items-center justify-center gap-2 rounded-full bg-bone-50 px-5 py-4 text-base font-semibold text-ink-950 active:scale-[0.98]">
                Abrir laboratório 3D <ArrowUpRight size={18} />
              </a>
              <a href={SITE.github} target="_blank" rel="noreferrer" className="flex items-center justify-center gap-2 text-sm text-bone-400">
                <GithubLogoIcon size={16} weight="fill" /> Desenvolvido por {SITE.autor}
              </a>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};
