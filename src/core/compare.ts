// Comparar monedas: curvas en % para verlas en el mismo gráfico.
import type { Candle } from "./gecko";

export interface CurvePoint { x: number; pct: number }

/**
 * "tiempo": % desde el primer punto común a todas (mismo momento).
 * "lanzamiento": % desde el primer precio, con x = minutos desde que se creó el par.
 */
export function normalize(series: { candles: Candle[]; createdAt: number | null }[], mode: "tiempo" | "lanzamiento"): CurvePoint[][] {
  if (mode === "tiempo") {
    const start = Math.max(...series.filter((s) => s.candles.length).map((s) => s.candles[0].at));
    return series.map((s) => {
      const c = s.candles.filter((x) => x.at >= start);
      if (!c.length) return [];
      const base = c[0].open;
      return c.map((x) => ({ x: x.at, pct: ((x.close - base) / base) * 100 }));
    });
  }
  return series.map((s) => {
    if (!s.candles.length) return [];
    const t0 = s.createdAt ?? s.candles[0].at;
    const base = s.candles[0].open;
    return s.candles.map((x) => ({ x: Math.max(0, Math.round((x.at - t0) / 60_000)), pct: ((x.close - base) / base) * 100 }));
  });
}
