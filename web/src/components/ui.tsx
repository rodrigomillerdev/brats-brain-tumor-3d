import { useId } from "react";
import type { CSSProperties } from "react";
import type { ReactNode } from "react";
import { motion } from "motion/react";
import { cn, formatNumber } from "../lib/cn";

/* Microinterações compartilhadas: escala 0,97 ao pressionar, foco visível, sem transition:all. */

type SliderProps = {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  decimals?: number;
  unit?: string;
  onChange: (value: number) => void;
  accent?: string;
};

export const Slider = ({ label, value, min, max, step = 0.01, decimals = 2, unit = "", onChange, accent }: SliderProps) => {
  const id = useId();
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className="group/slider">
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-[13px] text-bone-300">
          {label}
        </label>
        <output htmlFor={id} className="font-mono text-xs tabular-nums text-bone-100">
          {formatNumber(value, decimals)}
          {unit}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        data-lenis-prevent-wheel
        onChange={(e) => onChange(Number(e.target.value))}
        className="range w-full"
        style={{ "--fill": `${percent}%`, "--accent": accent ?? "var(--color-signal)" } as CSSProperties}
      />
    </div>
  );
};

type ToggleProps = { label: string; checked: boolean; onChange: (checked: boolean) => void; hint?: string };

export const Toggle = ({ label, checked, onChange, hint }: ToggleProps) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="flex w-full items-center justify-between gap-3 rounded-2xl px-1 py-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-signal/70"
  >
    <span>
      <span className="block text-[13px] text-bone-200">{label}</span>
      {hint && <span className="block text-[11px] text-bone-500">{hint}</span>}
    </span>
    <span
      className={cn(
        "relative h-6 w-10 shrink-0 rounded-full border transition-[background-color,border-color] duration-200",
        checked ? "border-signal/60 bg-signal/25" : "border-line bg-white/5",
      )}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 600, damping: 34 }}
        className={cn("absolute top-0.5 size-4.5 rounded-full", checked ? "right-0.5 bg-signal" : "left-0.5 bg-bone-400")}
      />
    </span>
  </button>
);

type Option<T extends string> = { value: T; label: ReactNode; title?: string };

type SegmentedProps<T extends string> = {
  options: Option<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
  layoutId: string;
  size?: "sm" | "md";
};

/** Pílulas com indicador deslizante (Motion layoutId). */
export const Segmented = <T extends string>({ options, value, onChange, label, layoutId, size = "md" }: SegmentedProps<T>) => (
  <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1 rounded-full border border-line bg-white/[0.03] p-1">
    {options.map((option) => {
      const active = option.value === value;
      return (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={active}
          title={option.title}
          onClick={() => onChange(option.value)}
          className={cn(
            "relative rounded-full font-medium outline-none transition-[color,transform] duration-150 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-signal/70",
            size === "sm" ? "px-3 py-1 text-xs" : "px-4 py-1.5 text-[13px]",
            active ? "text-ink-950" : "text-bone-300 hover:text-bone-50",
          )}
        >
          {active && (
            <motion.span
              layoutId={layoutId}
              className="absolute inset-0 rounded-full bg-bone-50"
              transition={{ type: "spring", stiffness: 500, damping: 38 }}
            />
          )}
          <span className="relative z-10 flex items-center gap-1.5">{option.label}</span>
        </button>
      );
    })}
  </div>
);

export const Badge = ({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "signal" | "warn" }) => (
  <span
    className={cn(
      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] leading-none",
      tone === "signal" && "border-signal/30 bg-signal/10 text-signal",
      tone === "warn" && "border-coral/40 bg-coral/10 text-coral",
      tone === "neutral" && "border-line bg-white/[0.04] text-bone-300",
    )}
  >
    {children}
  </span>
);

export const Eyebrow = ({ children }: { children: ReactNode }) => (
  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-bone-500">{children}</p>
);
