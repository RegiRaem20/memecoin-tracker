import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { Point } from "./types";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export const pointFromMarket = (at: number, m: MarketData, recovered = false): Point =>
  [at, m.priceUsd, m.priceSol, m.marketCapUsd, m.liquidityUsd, m.volume24hUsd, recovered ? 1 : 0];

/** Añade un punto en vivo, como mucho uno cada 5 minutos (el resto solo sirve para las órdenes). */
export function addLivePoint(points: Point[], p: Point): Point[] {
  const last = points[points.length - 1];
  if (last && p[0] - last[0] < 5 * MIN - 5_000) return points;
  return [...points, p];
}

/** Mezcla puntos recuperados de velas en el hueco en que la app estuvo cerrada. */
export function mergeRecovered(points: Point[], recovered: Point[]): Point[] {
  const all = [...points, ...recovered].sort((a, b) => a[0] - b[0]);
  const out: Point[] = [];
  for (const p of all) if (!out.length || out[out.length - 1][0] !== p[0]) out.push(p);
  return out;
}

/**
 * Reduce el historial para que quepa en el navegador:
 * último día cada 5 min, hasta 7 días cada 30 min, hasta 30 días cada hora, nada más antiguo.
 */
export function compact(points: Point[], now: number): Point[] {
  const out: Point[] = [];
  let lastKept = -Infinity;
  for (const p of points) {
    const age = now - p[0];
    if (age > 30 * DAY) continue;
    const step = age <= DAY ? 5 * MIN : age <= 7 * DAY ? 30 * MIN : HOUR;
    if (p[0] - lastKept >= step - 5_000) {
      out.push(p);
      lastKept = p[0];
    }
  }
  return out;
}

/** Punto más cercano a un instante dado (para comparar "desde tu última visita"). */
export function pointAt(points: Point[], at: number): Point | null {
  let best: Point | null = null;
  for (const p of points) {
    if (p[0] <= at) best = p;
    else break;
  }
  return best;
}

/** Último valor conocido de una columna (los puntos recuperados no traen liquidez ni volumen). */
export function lastKnown(points: Point[], col: 1 | 2 | 3 | 4 | 5): number | null {
  for (let i = points.length - 1; i >= 0; i--) {
    const v = points[i][col];
    if (v != null) return v;
  }
  return null;
}
