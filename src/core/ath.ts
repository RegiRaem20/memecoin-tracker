// ATH (máximo histórico de market cap) de cada moneda, con lo que hay guardado:
// velas diarias de GeckoTerminal (desde el lanzamiento) + mediciones propias + precio actual.
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { AppState } from "./types";

export interface Ath { mc: number; at: number | null; fromPct: number | null; x: number | null }

export function athOf(s: AppState, mint: string, m: MarketData | undefined, extraHighs: { mc: number; at: number }[] = []): Ath | null {
  const h = s.history[mint] ?? [];
  const lastP = [...h].reverse().find((p) => p[1] != null && p[3] != null);
  const supply = m?.marketCapUsd && m.priceUsd ? m.marketCapUsd / m.priceUsd : lastP ? (lastP[3] as number) / (lastP[1] as number) : null;
  let best: { mc: number; at: number | null } | null = null;
  const consider = (mc: number | null | undefined, at: number | null) => { if (mc != null && mc > 0 && (!best || mc > best.mc)) best = { mc, at }; };
  for (const p of h) consider(p[3], p[0]);
  if (supply) for (const d of s.daily?.[mint] ?? []) consider(d.high * supply, new Date(`${d.day}T12:00:00`).getTime());
  for (const x of extraHighs) consider(x.mc, x.at);
  const now = m?.marketCapUsd ?? (lastP ? (lastP[3] as number) : null);
  consider(now, Date.now());
  if (!best) return null;
  const b = best as { mc: number; at: number | null };
  return { mc: b.mc, at: b.at, fromPct: now ? ((now - b.mc) / b.mc) * 100 : null, x: now ? b.mc / now : null };
}
