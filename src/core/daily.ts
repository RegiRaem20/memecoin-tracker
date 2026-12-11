// Registro diario: precio medio, apertura, cierre, máximo, mínimo y volumen de cada día por moneda.
import { geckoFetch } from "./gecko";
import type { Point } from "./types";

export interface DayRec {
  day: string; // AAAA-MM-DD (hora local)
  avgUsd: number; // precio medio del día ((máx + mín + cierre) / 3 con velas; media de mediciones si es local)
  open: number;
  high: number;
  low: number;
  close: number;
  avgMc: number | null;
  volume: number | null;
  source: "velas" | "local";
}

export const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/** Velas diarias de GeckoTerminal en USD (sin clave). */
export async function fetchDailyUsd(pool: string, limit = 90): Promise<{ at: number; o: number; h: number; l: number; c: number; v: number }[]> {
  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/day?aggregate=1&limit=${limit}&token=base`;
  const res = await geckoFetch(url);
  if (res.status === 429) throw new Error("GeckoTerminal pide esperar un minuto (límite gratis).");
  if (!res.ok) throw new Error(`GeckoTerminal respondió ${res.status}`);
  const body = await res.json();
  const list: number[][] = body?.data?.attributes?.ohlcv_list ?? [];
  return list
    .map(([t, o, h, l, c, v]) => ({ at: t * 1000, o: +o, h: +h, l: +l, c: +c, v: +v || 0 }))
    .filter((x) => [x.o, x.h, x.l, x.c].every((n) => Number.isFinite(n) && n > 0))
    .sort((a, b) => a.at - b.at);
}

/** Convierte velas diarias en registros. `mcPerUsd` = suministro (MC ÷ precio) para pasar a market cap. */
export function daysFromCandles(candles: { at: number; o: number; h: number; l: number; c: number; v: number }[], mcPerUsd: number | null): DayRec[] {
  return candles.map((x) => {
    const avg = (x.h + x.l + x.c) / 3;
    return { day: dayKey(x.at + 12 * 3600_000), avgUsd: avg, open: x.o, high: x.h, low: x.l, close: x.c, avgMc: mcPerUsd ? avg * mcPerUsd : null, volume: x.v, source: "velas" };
  });
}

/** Registros a partir de las mediciones guardadas en el navegador. */
export function daysFromHistory(points: Point[]): DayRec[] {
  const g = new Map<string, Point[]>();
  for (const p of points) if (p[1] != null) {
    const k = dayKey(p[0]);
    if (!g.has(k)) g.set(k, []);
    g.get(k)!.push(p);
  }
  return [...g.entries()].map(([day, ps]) => {
    const pr = ps.map((p) => p[1] as number);
    const mcs = ps.map((p) => p[3]).filter((x): x is number => x != null);
    return {
      day, avgUsd: pr.reduce((a, b) => a + b, 0) / pr.length, open: pr[0], high: Math.max(...pr), low: Math.min(...pr), close: pr[pr.length - 1],
      avgMc: mcs.length ? mcs.reduce((a, b) => a + b, 0) / mcs.length : null, volume: null, source: "local" as const,
    };
  }).sort((a, b) => a.day.localeCompare(b.day));
}

/** Une registros: las velas mandan sobre las mediciones locales del mismo día. */
export function mergeDays(...lists: DayRec[][]): DayRec[] {
  const m = new Map<string, DayRec>();
  for (const list of lists) for (const d of list) {
    const cur = m.get(d.day);
    if (!cur || (cur.source === "local" && d.source === "velas") || (cur.source === d.source)) m.set(d.day, d);
  }
  return [...m.values()].sort((a, b) => a.day.localeCompare(b.day)).slice(-180);
}
