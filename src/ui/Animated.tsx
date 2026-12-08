import { useEffect, useRef, useState } from "react";

/**
 * Número que se anima al cambiar y parpadea en verde o rojo según suba o baje.
 */
export function AnimatedNumber({ value, format, className = "", colorBySign = false }: {
  value: number | null | undefined;
  format: (n: number | null) => string;
  className?: string;
  colorBySign?: boolean;
}) {
  const [shown, setShown] = useState<number | null>(value ?? null);
  const [flash, setFlash] = useState<"" | "flash-up" | "flash-down">("");
  const prev = useRef<number | null>(value ?? null);

  useEffect(() => {
    const to = value ?? null;
    const from = prev.current;
    prev.current = to;
    if (to == null || from == null || from === to) {
      setShown(to);
      return;
    }
    setFlash(to > from ? "flash-up" : "flash-down");
    const t0 = performance.now();
    const D = 600;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / D);
      const e = 1 - Math.pow(1 - k, 3);
      setShown(from + (to - from) * e);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    const off = setTimeout(() => setFlash(""), 900);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(off);
    };
  }, [value]);

  const sign = colorBySign && shown != null ? (shown > 0 ? "up" : shown < 0 ? "down" : "") : "";
  return <span className={`anum ${flash} ${sign} ${className}`}>{format(shown)}</span>;
}

/** Pastilla de % de cambio coloreada. */
export function ChangePill({ label, value }: { label: string; value: number | null | undefined }) {
  const cls = value == null ? "" : value > 0 ? "up" : value < 0 ? "down" : "";
  const txt = value == null ? "—" : `${value > 0 ? "+" : ""}${value.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;
  return <span className={`pill ${cls}`}><span className="pill-label">{label}</span> {txt}</span>;
}
