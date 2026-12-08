// Cálculos en vivo de tus posiciones de práctica (ganancia/pérdida desde la entrada).
import { simulateSell, type Position } from "../../supabase/functions/_shared/paper.ts";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { lastKnown } from "./history";
import type { AppState, FillRec } from "./types";

export interface Quote {
  priceSol: number | null;
  priceUsd: number | null;
  mcUsd: number | null;
  liquidityUsd: number | null;
  /** Para pasar de precio en SOL a market cap en USD y a precio en USD. */
  mcPerSol: number | null;
  usdPerSol: number | null;
}

/** Precio actual de una moneda: DexScreener en vivo o, si aún no ha llegado, la última medición guardada. */
export function quote(s: AppState, mint: string, m: MarketData | undefined): Quote {
  const h = s.history[mint] ?? [];
  const priceSol = m?.priceSol ?? lastKnown(h, 2);
  const priceUsd = m?.priceUsd ?? lastKnown(h, 1);
  const mcUsd = m?.marketCapUsd ?? lastKnown(h, 3);
  return {
    priceSol, priceUsd, mcUsd,
    liquidityUsd: m?.liquidityUsd ?? lastKnown(h, 4),
    mcPerSol: priceSol && mcUsd ? mcUsd / priceSol : null,
    usdPerSol: priceSol && priceUsd ? priceUsd / priceSol : null,
  };
}

export interface LivePnl {
  tokens: number;
  costSol: number;
  valueSol: number;
  pnlSol: number;
  pnlPct: number;
  pnlUsd: number | null;
  valueUsd: number | null;
  multiple: number;
  /** Market cap medio de entrada (con comisiones incluidas). */
  entryMc: number | null;
  /** SOL que recibirías vendiendo todo ahora (comisiones e impacto incluidos). */
  exitSol: number | null;
}

export function livePnl(pos: Position, q: Quote): LivePnl | null {
  if (!q.priceSol || pos.tokens <= 0) return null;
  const valueSol = pos.tokens * q.priceSol;
  const pnlSol = valueSol - pos.costSol;
  const exit = simulateSell(pos.tokens, { priceSol: q.priceSol, priceUsd: q.priceUsd, liquidityUsd: q.liquidityUsd });
  return {
    tokens: pos.tokens,
    costSol: pos.costSol,
    valueSol,
    pnlSol,
    pnlPct: pos.costSol > 0 ? (pnlSol / pos.costSol) * 100 : 0,
    pnlUsd: q.usdPerSol != null ? pnlSol * q.usdPerSol : null,
    valueUsd: q.usdPerSol != null ? valueSol * q.usdPerSol : null,
    multiple: pos.costSol > 0 ? valueSol / pos.costSol : 0,
    entryMc: q.mcPerSol != null ? (pos.costSol / pos.tokens) * q.mcPerSol : null,
    exitSol: exit?.sol ?? null,
  };
}

export interface EntryInfo {
  firstAt: string;
  lastAt: string;
  buys: number;
  /** Market cap medio al que compraste (ponderado por SOL). */
  avgMc: number | null;
}

/** Cuándo y a qué market cap entraste en la posición abierta (desde la última vez que estuvo cerrada). */
export function entryInfo(fills: FillRec[], mint: string): EntryInfo | null {
  const list = fills.filter((f) => f.mint === mint).sort((a, b) => a.at.localeCompare(b.at) || a.id - b.id);
  let tokens = 0, bought = 0;
  let open: FillRec[] = [];
  for (const f of list) {
    if (f.side === "compra") {
      if (tokens <= bought * 1e-6) { open = []; tokens = 0; bought = 0; }
      tokens += f.tokens; bought += f.tokens; open.push(f);
    } else tokens -= f.tokens;
  }
  if (!open.length || tokens <= bought * 1e-6) return null;
  const withMc = open.filter((f) => f.mcUsd != null);
  const sol = withMc.reduce((a, f) => a + f.sol, 0);
  return {
    firstAt: open[0].at,
    lastAt: open[open.length - 1].at,
    buys: open.length,
    avgMc: sol > 0 ? withMc.reduce((a, f) => a + (f.mcUsd as number) * f.sol, 0) / sol : null,
  };
}
