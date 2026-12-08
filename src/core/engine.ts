// Lógica de la práctica sobre el estado guardado en el navegador. Funciones puras: reciben
// el estado y devuelven uno nuevo, para poder probarlas sin red ni navegador.
import {
  mcToPriceSol, portfolio, simulateBuy, simulateSell, THROUGH_PCT, type Execution,
} from "../../supabase/functions/_shared/paper.ts";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { Candle } from "./gecko";
import type { AppState, FillRec, Order } from "./types";

export class PaperError extends Error {}

export function currentFills(s: AppState) {
  return s.paper.fills.filter((f) => f.session === s.paper.session);
}

export function openOrders(s: AppState, mint?: string) {
  return s.paper.orders.filter((o) => o.session === s.paper.session && o.status === "abierta" && (!mint || o.mint === mint));
}

export function paperPortfolio(s: AppState) {
  const p = portfolio(currentFills(s).map((f) => ({ ...f })), s.paper.startingSol);
  const reserved = openOrders(s).filter((o) => o.side === "compra").reduce((a, o) => a + (o.solAmount ?? 0), 0);
  return { ...p, reserved, available: p.cash - reserved };
}

export function heldTokens(s: AppState, mint: string): number {
  return paperPortfolio(s).positions.find((p) => p.mint === mint)?.tokens ?? 0;
}

function addOrder(s: AppState, o: Omit<Order, "id" | "session" | "status" | "failReason" | "doneAt">): [AppState, Order] {
  const order: Order = { ...o, id: s.paper.nextId, session: s.paper.session, status: "abierta", failReason: null, doneAt: null };
  return [{ ...s, paper: { ...s.paper, nextId: s.paper.nextId + 1, orders: [...s.paper.orders, order] } }, order];
}

function fill(s: AppState, order: Order, exec: Execution, at: string, mcUsd: number | null, recovered: boolean): AppState {
  const rec: FillRec = {
    id: s.paper.nextId, session: order.session, orderId: order.id, mint: order.mint, side: order.side,
    tokens: exec.tokens, sol: exec.sol, priceSol: exec.priceSol, feeSol: exec.feeSol, impactPct: exec.impactPct,
    mcUsd, at, recovered,
  };
  return {
    ...s,
    paper: {
      ...s.paper,
      nextId: s.paper.nextId + 1,
      fills: [...s.paper.fills, rec],
      orders: s.paper.orders.map((o) => (o.id === order.id ? { ...o, status: "ejecutada", doneAt: at } : o)),
    },
  };
}

function requirePrice(m: MarketData | null | undefined): asserts m is MarketData & { priceSol: number } {
  if (!m?.priceSol) throw new PaperError("No hay precio en SOL para esta moneda ahora mismo (el par no cotiza contra SOL o DexScreener no responde).");
}

const pool = (m: MarketData, priceSol = m.priceSol!) => ({
  priceSol,
  priceUsd: m.priceUsd == null ? null : m.priceUsd * (priceSol / m.priceSol!),
  liquidityUsd: m.liquidityUsd,
});

const mcAt = (m: MarketData, priceSol: number) => (m.marketCapUsd == null ? null : m.marketCapUsd * (priceSol / m.priceSol!));

export function buy(s: AppState, mint: string, solAmount: number, kind: "mercado" | "limite", triggerMcUsd: number | null, m: MarketData | null, now: Date): AppState {
  if (!s.tokens[mint]) throw new PaperError("Añade primero la moneda.");
  if (!(solAmount > 0)) throw new PaperError("Indica cuántos SOL quieres gastar.");
  const { available } = paperPortfolio(s);
  if (solAmount > available + 1e-9) throw new PaperError(`Saldo insuficiente: tienes ${available.toFixed(3)} SOL disponibles.`);
  requirePrice(m);
  const at = now.toISOString();

  if (kind === "limite") {
    const t = mcToPriceSol(triggerMcUsd ?? 0, m.marketCapUsd ?? 0, m.priceSol);
    if (!t) throw new PaperError("Indica el market cap al que quieres comprar.");
    if (t >= m.priceSol) throw new PaperError("Ese market cap está por encima del actual: para comprar ya, usa una orden a mercado.");
    return addOrder(s, { mint, side: "compra", kind, solAmount, tokenFraction: null, triggerPriceSol: t, triggerMcUsd, createdAt: at })[0];
  }
  const exec = simulateBuy(solAmount, pool(m));
  if (!exec) throw new PaperError("Importe demasiado pequeño para cubrir las comisiones.");
  const [s2, o] = addOrder(s, { mint, side: "compra", kind: "mercado", solAmount, tokenFraction: null, triggerPriceSol: null, triggerMcUsd: null, createdAt: at });
  return fill(s2, o, exec, at, m.marketCapUsd, false);
}

export function sell(s: AppState, mint: string, fraction: number, kind: "mercado" | "limite" | "stop", triggerMcUsd: number | null, m: MarketData | null, now: Date): AppState {
  if (!(fraction > 0 && fraction <= 1)) throw new PaperError("Indica qué parte de la posición vender.");
  const held = heldTokens(s, mint);
  if (held <= 0) throw new PaperError("No tienes posición abierta en esta moneda.");
  requirePrice(m);
  const at = now.toISOString();

  if (kind !== "mercado") {
    const t = mcToPriceSol(triggerMcUsd ?? 0, m.marketCapUsd ?? 0, m.priceSol);
    if (!t) throw new PaperError("Indica el market cap de la orden.");
    if (kind === "limite" && t <= m.priceSol) throw new PaperError("Una toma de beneficios tiene que estar por encima del market cap actual.");
    if (kind === "stop" && t >= m.priceSol) throw new PaperError("Un stop-loss tiene que estar por debajo del market cap actual.");
    return addOrder(s, { mint, side: "venta", kind, solAmount: null, tokenFraction: fraction, triggerPriceSol: t, triggerMcUsd, createdAt: at })[0];
  }
  const exec = simulateSell(held * fraction, pool(m));
  if (!exec) throw new PaperError("No se pudo simular la venta.");
  const [s2, o] = addOrder(s, { mint, side: "venta", kind: "mercado", solAmount: null, tokenFraction: fraction, triggerPriceSol: null, triggerMcUsd: null, createdAt: at });
  return fill(s2, o, exec, at, m.marketCapUsd, false);
}

export function cancel(s: AppState, orderId: number, now: Date): AppState {
  return {
    ...s,
    paper: {
      ...s.paper,
      orders: s.paper.orders.map((o) => (o.id === orderId && o.status === "abierta" ? { ...o, status: "cancelada", doneAt: now.toISOString() } : o)),
    },
  };
}

export function reset(s: AppState, startingSol: number, now: Date): AppState {
  if (!(startingSol > 0 && startingSol <= 10_000)) throw new PaperError("Saldo inicial no válido.");
  const at = now.toISOString();
  return {
    ...s,
    paper: {
      ...s.paper,
      startingSol,
      session: s.paper.session + 1,
      startedAt: at,
      orders: s.paper.orders.map((o) => (o.status === "abierta" ? { ...o, status: "cancelada", doneAt: at } : o)),
    },
  };
}

/**
 * Revisa las órdenes pendientes de una moneda contra una serie de precios en SOL
 * (velas recuperadas o el precio en vivo, que es una vela con apertura = máximo = mínimo = cierre).
 * Devuelve el estado nuevo y cuántas órdenes se ejecutaron.
 */
export function processOrders(s: AppState, mint: string, candles: Candle[], m: MarketData, recovered: boolean): [AppState, number] {
  if (!m.priceSol) return [s, 0];
  let state = s;
  let filled = 0;
  for (const c of [...candles].sort((a, b) => a.at - b.at)) {
    for (const o of openOrders(state, mint)) {
      // Una orden no puede ejecutarse con precios anteriores a su creación.
      if (c.at < new Date(o.createdAt).getTime() - 60_000 || o.triggerPriceSol == null) continue;
      const t = o.triggerPriceSol;
      let price: number | null = null;
      if (o.side === "compra" && o.kind === "limite" && c.low <= t * (1 - THROUGH_PCT)) price = Math.min(t, c.open);
      if (o.side === "venta" && o.kind === "limite" && c.high >= t * (1 + THROUGH_PCT)) price = Math.max(t, c.open);
      if (o.side === "venta" && o.kind === "stop" && c.low <= t) price = Math.min(t, c.open);
      if (price == null) continue;

      const at = new Date(Math.max(c.at, new Date(o.createdAt).getTime())).toISOString();
      const exec = o.side === "compra"
        ? simulateBuy(o.solAmount ?? 0, pool(m, price))
        : simulateSell(heldTokens(state, mint) * (o.tokenFraction ?? 0), pool(m, price));
      if (!exec) {
        state = {
          ...state,
          paper: {
            ...state.paper,
            orders: state.paper.orders.map((x) => (x.id === o.id
              ? { ...x, status: "fallida", failReason: o.side === "venta" ? "No había posición que vender" : "Importe demasiado pequeño", doneAt: at }
              : x)),
          },
        };
        continue;
      }
      state = fill(state, o, exec, at, mcAt(m, price), recovered);
      filled++;
    }
  }
  return [state, filled];
}

/**
 * Cambia una orden pendiente (market cap objetivo, cantidad y, en ventas, límite ↔ stop).
 * Se valida igual que al crearla; la orden conserva su número.
 */
export function modify(
  s: AppState, orderId: number,
  changes: { triggerMcUsd: number; solAmount?: number; tokenFraction?: number; kind?: "limite" | "stop" },
  m: MarketData | null, now: Date,
): AppState {
  const o = openOrders(s).find((x) => x.id === orderId);
  if (!o) throw new PaperError("Esa orden ya no está pendiente.");
  const without: AppState = { ...s, paper: { ...s.paper, orders: s.paper.orders.filter((x) => x.id !== orderId) } };
  const next = o.side === "compra"
    ? buy(without, o.mint, changes.solAmount ?? o.solAmount ?? 0, "limite", changes.triggerMcUsd, m, now)
    : sell(without, o.mint, changes.tokenFraction ?? o.tokenFraction ?? 0, changes.kind ?? (o.kind as "limite" | "stop"), changes.triggerMcUsd, m, now);
  const c = next.paper.orders[next.paper.orders.length - 1];
  return {
    ...s,
    paper: {
      ...s.paper,
      orders: s.paper.orders.map((x) => (x.id === orderId
        ? { ...x, kind: c.kind, solAmount: c.solAmount, tokenFraction: c.tokenFraction, triggerPriceSol: c.triggerPriceSol, triggerMcUsd: c.triggerMcUsd }
        : x)),
    },
  };
}
