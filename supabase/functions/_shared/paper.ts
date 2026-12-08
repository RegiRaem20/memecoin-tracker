// Modo práctica: simulación de operaciones con saldo ficticio en SOL.
// Supuestos (ajustables cuando tengamos datos reales):
// - Comisión del protocolo: 1% por operación (conservador).
// - Priority fee 0,0001 SOL y bribe 0,0003 SOL por transacción (ajustes de cuenta pequeña, X7 del vault).
// - Impacto en precio según una pool de producto constante con la liquidez que da DexScreener.
//   Sin dato de liquidez (bonding curve) se aplica un 2% de impacto fijo.

export const FEE_PCT = 0.01;
export const PRIORITY_FEE_SOL = 0.0001;
export const BRIBE_SOL = 0.0003;
export const FIXED_FEE_SOL = PRIORITY_FEE_SOL + BRIBE_SOL;
export const FALLBACK_IMPACT = 0.02;
// Una orden límite solo se ejecuta si el precio la atraviesa al menos un 1% (no basta con rozarla).
export const THROUGH_PCT = 0.01;

export interface PoolState {
  priceSol: number;
  priceUsd: number | null;
  liquidityUsd: number | null;
}

export interface Execution {
  tokens: number;
  sol: number; // SOL pagados (compra) o recibidos (venta), todo incluido
  priceSol: number; // precio medio efectivo
  feeSol: number;
  impactPct: number;
}

function solReserve(p: PoolState): number | null {
  if (!p.liquidityUsd || !p.priceUsd || p.priceSol <= 0) return null;
  const solUsd = p.priceUsd / p.priceSol;
  return solUsd > 0 ? p.liquidityUsd / 2 / solUsd : null;
}

export function simulateBuy(solIn: number, p: PoolState): Execution | null {
  const protocolFee = solIn * FEE_PCT;
  const net = solIn - protocolFee - FIXED_FEE_SOL;
  if (net <= 0 || p.priceSol <= 0) return null;
  const R = solReserve(p);
  const ideal = net / p.priceSol;
  const tokens = R ? (R / p.priceSol) * net / (R + net) : ideal * (1 - FALLBACK_IMPACT);
  return {
    tokens,
    sol: solIn,
    priceSol: solIn / tokens,
    feeSol: protocolFee + FIXED_FEE_SOL,
    impactPct: (1 - tokens / ideal) * 100,
  };
}

export function simulateSell(tokens: number, p: PoolState): Execution | null {
  if (tokens <= 0 || p.priceSol <= 0) return null;
  const R = solReserve(p);
  const ideal = tokens * p.priceSol;
  const gross = R ? R * tokens / (R / p.priceSol + tokens) : ideal * (1 - FALLBACK_IMPACT);
  const protocolFee = gross * FEE_PCT;
  const sol = Math.max(0, gross - protocolFee - FIXED_FEE_SOL);
  return {
    tokens,
    sol,
    priceSol: sol / tokens,
    feeSol: protocolFee + FIXED_FEE_SOL,
    impactPct: (1 - gross / ideal) * 100,
  };
}

export type Side = "compra" | "venta";
export type OrderKind = "mercado" | "limite" | "stop";

export interface OpenOrder {
  side: Side;
  kind: OrderKind;
  triggerPriceSol: number | null;
}

/** ¿La orden pendiente se ejecuta con este precio? Devuelve el precio de ejecución o null. */
export function triggerFill(o: OpenOrder, priceSol: number): number | null {
  if (o.triggerPriceSol == null || priceSol <= 0) return null;
  const t = o.triggerPriceSol;
  if (o.side === "compra" && o.kind === "limite") return priceSol <= t * (1 - THROUGH_PCT) ? t : null;
  if (o.side === "venta" && o.kind === "limite") return priceSol >= t * (1 + THROUGH_PCT) ? t : null;
  // Stop: se vende al precio que haya en ese momento, que puede ser peor que el stop.
  if (o.side === "venta" && o.kind === "stop") return priceSol <= t ? priceSol : null;
  return null;
}

/** Convierte un market cap objetivo en precio en SOL, usando la relación actual precio/MC. */
export function mcToPriceSol(targetMcUsd: number, nowMcUsd: number, nowPriceSol: number): number | null {
  if (targetMcUsd <= 0 || nowMcUsd <= 0 || nowPriceSol <= 0) return null;
  return nowPriceSol * (targetMcUsd / nowMcUsd);
}

// ---------------- Cartera y métricas ----------------

export interface Fill {
  mint: string;
  side: Side;
  tokens: number;
  sol: number;
  at: string;
  verdict?: string | null;
}

export interface Position {
  mint: string;
  tokens: number;
  costSol: number; // coste de lo que queda abierto
  boughtSol: number;
  soldSol: number;
}

export interface Trade {
  mint: string;
  openedAt: string;
  closedAt: string;
  boughtSol: number;
  soldSol: number;
  pnlSol: number;
  multiple: number;
  verdict: string | null;
  sizePctOfEquity: number;
}

// Una posición se da por cerrada cuando queda menos de una millonésima de lo comprado.
const DUST = 1e-6;

/** Recorre las ejecuciones en orden y devuelve posiciones abiertas, operaciones cerradas y caja. */
export function portfolio(fills: Fill[], startingSol: number) {
  const sorted = [...fills].sort((a, b) => a.at.localeCompare(b.at));
  const open = new Map<string, Position & { openedAt: string; verdict: string | null; sizePct: number; boughtTokens: number }>();
  const trades: Trade[] = [];
  let cash = startingSol;
  let realized = 0;

  for (const f of sorted) {
    let p = open.get(f.mint);
    if (f.side === "compra") {
      if (!p) {
        p = { mint: f.mint, tokens: 0, costSol: 0, boughtSol: 0, soldSol: 0, openedAt: f.at, verdict: f.verdict ?? null,
          sizePct: (f.sol / (startingSol + realized)) * 100, boughtTokens: 0 };
        open.set(f.mint, p);
      }
      p.tokens += f.tokens;
      p.boughtTokens += f.tokens;
      p.costSol += f.sol;
      p.boughtSol += f.sol;
      cash -= f.sol;
    } else {
      if (!p || p.tokens <= 0) continue;
      const sold = Math.min(f.tokens, p.tokens);
      p.costSol -= p.costSol * (sold / p.tokens);
      p.tokens -= sold;
      p.soldSol += f.sol;
      cash += f.sol;
      if (p.tokens <= p.boughtTokens * DUST) {
        const pnl = p.soldSol - p.boughtSol;
        realized += pnl;
        trades.push({
          mint: p.mint, openedAt: p.openedAt, closedAt: f.at, boughtSol: p.boughtSol, soldSol: p.soldSol, pnlSol: pnl,
          multiple: p.boughtSol > 0 ? p.soldSol / p.boughtSol : 0, verdict: p.verdict, sizePctOfEquity: p.sizePct,
        });
        open.delete(f.mint);
      }
    }
  }
  const positions: Position[] = [...open.values()].map(({ mint, tokens, costSol, boughtSol, soldSol }) => ({ mint, tokens, costSol, boughtSol, soldSol }));
  return { cash, positions, trades, realized };
}

export interface Metrics {
  closedTrades: number;
  winRatePct: number | null;
  realizedSol: number;
  avgMultipleWinners: number | null;
  avgMultipleLosers: number | null;
  maxDrawdownPct: number;
  avgSizePct: number | null;
  byVerdict: Record<string, { trades: number; pnlSol: number }>;
}

export function metrics(trades: Trade[], startingSol: number): Metrics {
  const winners = trades.filter((t) => t.pnlSol > 0);
  const losers = trades.filter((t) => t.pnlSol <= 0);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  let equity = startingSol;
  let peak = startingSol;
  let maxDd = 0;
  const byVerdict: Metrics["byVerdict"] = {};
  for (const t of [...trades].sort((a, b) => a.closedAt.localeCompare(b.closedAt))) {
    equity += t.pnlSol;
    peak = Math.max(peak, equity);
    if (peak > 0) maxDd = Math.max(maxDd, ((peak - equity) / peak) * 100);
    const k = t.verdict ?? "sin_veredicto";
    byVerdict[k] ??= { trades: 0, pnlSol: 0 };
    byVerdict[k].trades++;
    byVerdict[k].pnlSol += t.pnlSol;
  }
  return {
    closedTrades: trades.length,
    winRatePct: trades.length ? (winners.length / trades.length) * 100 : null,
    realizedSol: trades.reduce((s, t) => s + t.pnlSol, 0),
    avgMultipleWinners: avg(winners.map((t) => t.multiple)),
    avgMultipleLosers: avg(losers.map((t) => t.multiple)),
    maxDrawdownPct: maxDd,
    avgSizePct: avg(trades.map((t) => t.sizePctOfEquity)),
    byVerdict,
  };
}
