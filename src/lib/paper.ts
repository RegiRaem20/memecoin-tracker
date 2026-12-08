import { metrics, portfolio, type Fill } from "../../supabase/functions/_shared/paper.ts";
import { supabase } from "./supabase";

export async function paperAction(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke("paper-trade", { body });
  if (error) {
    const ctx = (error as { context?: Response }).context;
    const b = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new Error(b?.error ?? error.message);
  }
  return data;
}

export interface OrderRow {
  id: number;
  mint: string;
  side: "compra" | "venta";
  kind: "mercado" | "limite" | "stop";
  sol_amount: number | null;
  token_fraction: number | null;
  trigger_mc_usd: number | null;
  status: string;
  fail_reason: string | null;
  created_at: string;
}

export interface FillRow extends Fill {
  id: number;
  price_sol: number;
  fee_sol: number;
  impact_pct: number | null;
  mc_usd: number | null;
}

export interface LastPrice {
  priceSol: number | null;
  mcUsd: number | null;
  at: string | null;
}

/** Carga la cuenta de práctica completa (sesión actual) y el último precio de cada moneda. */
export async function loadPaperState() {
  const { data: account } = await supabase.from("paper_account").select("*").eq("id", 1).single();
  const session = account?.session ?? 1;
  const startingSol = Number(account?.starting_sol ?? 2);
  const { data: fillRows } = await supabase.from("paper_fills").select("*").eq("session", session).order("at", { ascending: false });
  const { data: orderRows } = await supabase.from("paper_orders").select("*").eq("session", session).order("created_at", { ascending: false }).limit(100);
  const fills: FillRow[] = (fillRows ?? []).map((f) => ({ ...f, tokens: Number(f.tokens), sol: Number(f.sol), price_sol: Number(f.price_sol), fee_sol: Number(f.fee_sol) }));
  const p = portfolio(fills, startingSol);
  const orders: OrderRow[] = orderRows ?? [];
  const mints = [...new Set([...p.positions.map((x) => x.mint), ...orders.filter((o) => o.status === "abierta").map((o) => o.mint)])];
  const prices = new Map<string, LastPrice>();
  await Promise.all(mints.map(async (m) => prices.set(m, await lastPrice(m))));
  const { data: tokens } = await supabase.from("tokens").select("mint,symbol").in("mint", mints.length ? mints : [""]);
  const symbols = new Map((tokens ?? []).map((t) => [t.mint, t.symbol as string | null]));
  const openValue = p.positions.reduce((s, pos) => s + pos.tokens * (prices.get(pos.mint)?.priceSol ?? 0), 0);
  const reserved = orders.filter((o) => o.status === "abierta" && o.side === "compra").reduce((s, o) => s + Number(o.sol_amount ?? 0), 0);
  return {
    account: { session, startingSol, startedAt: account?.started_at as string | undefined },
    fills, orders, prices, symbols, ...p,
    reserved,
    available: p.cash - reserved,
    equity: p.cash + openValue,
    metrics: metrics(p.trades, startingSol),
  };
}

export async function lastPrice(mint: string): Promise<LastPrice> {
  const { data } = await supabase.from("price_ticks").select("price_sol,mc_usd,at").eq("mint", mint).order("at", { ascending: false }).limit(1).maybeSingle();
  return { priceSol: data?.price_sol == null ? null : Number(data.price_sol), mcUsd: data?.mc_usd == null ? null : Number(data.mc_usd), at: data?.at ?? null };
}

export const sol = (n: number | null | undefined, digits = 3) =>
  n == null || !Number.isFinite(n) ? "—" : `${n.toLocaleString("es-ES", { minimumFractionDigits: digits, maximumFractionDigits: digits })} SOL`;
