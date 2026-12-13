// Feed de transacciones del par (GeckoTerminal sin clave: últimas 300 operaciones de las 24 h).
import { geckoFetch } from "./gecko";

export interface Trade {
  id: string;
  at: number;          // ms
  kind: "buy" | "sell";
  wallet: string;
  tx: string;
  usd: number;
  tokens: number;      // cantidad del token base
  quote: number;       // cantidad de la moneda de cotización (normalmente SOL)
  priceUsd: number;    // precio del token base en USD
}

// deno-lint-ignore no-explicit-any
export function parseTrades(body: any): Trade[] {
  // deno-lint-ignore no-explicit-any
  const list: any[] = body?.data ?? [];
  return list.map((d) => {
    const a = d.attributes ?? {};
    const buy = a.kind === "buy";
    return {
      id: String(d.id ?? a.tx_hash),
      at: new Date(a.block_timestamp).getTime(),
      kind: buy ? "buy" : "sell",
      wallet: String(a.tx_from_address ?? ""),
      tx: String(a.tx_hash ?? ""),
      usd: +a.volume_in_usd || 0,
      tokens: +(buy ? a.to_token_amount : a.from_token_amount) || 0,
      quote: +(buy ? a.from_token_amount : a.to_token_amount) || 0,
      priceUsd: +(buy ? a.price_to_in_usd : a.price_from_in_usd) || 0,
    } as Trade;
  }).filter((t) => Number.isFinite(t.at)).sort((a, b) => b.at - a.at);
}

const cache = new Map<string, { at: number; trades: Trade[] }>();
export async function fetchTrades(pool: string, maxAgeMs = 15_000): Promise<Trade[]> {
  const hit = cache.get(pool);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.trades;
  const res = await geckoFetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/trades`);
  if (!res.ok) throw new Error(`GeckoTerminal respondió ${res.status}`);
  const trades = parseTrades(await res.json());
  cache.set(pool, { at: Date.now(), trades });
  return trades;
}

/** Umbral de "ballena": la mayor de 500 $ y el percentil 95 de las operaciones. */
export function whaleThreshold(trades: Trade[]): number {
  if (!trades.length) return 500;
  const v = trades.map((t) => t.usd).sort((a, b) => a - b);
  return Math.max(500, v[Math.floor(v.length * 0.95)] ?? 0);
}

export interface WalletStat { wallet: string; buys: number; sells: number; boughtUsd: number; soldUsd: number }
export function walletStats(trades: Trade[]): Map<string, WalletStat> {
  const m = new Map<string, WalletStat>();
  for (const t of trades) {
    const w = m.get(t.wallet) ?? { wallet: t.wallet, buys: 0, sells: 0, boughtUsd: 0, soldUsd: 0 };
    if (t.kind === "buy") { w.buys++; w.boughtUsd += t.usd; } else { w.sells++; w.soldUsd += t.usd; }
    m.set(t.wallet, w);
  }
  return m;
}

export interface Cluster { at: number; wallets: string[]; trades: Trade[]; usd: number; spreadPct: number }

/**
 * Multi-wallet (regla de las notas de Mike): 2–4 wallets distintas comprando a la vez
 * (mismo segundo) cantidades casi iguales. Mismo segundo = la API no da milisegundos.
 */
export function multiWallet(trades: Trade[], tolerancePct = 12, windowMs = 1000): Cluster[] {
  const buys = trades.filter((t) => t.kind === "buy" && t.usd >= 20).sort((a, b) => a.at - b.at);
  const out: Cluster[] = [];
  let i = 0;
  while (i < buys.length) {
    let j = i;
    while (j + 1 < buys.length && buys[j + 1].at - buys[i].at <= windowMs) j++;
    const group = buys.slice(i, j + 1);
    // Dentro del grupo, el subconjunto de wallets distintas con importes parecidos (en tokens).
    const byWallet = new Map<string, Trade>();
    for (const t of group) if (!byWallet.has(t.wallet)) byWallet.set(t.wallet, t);
    const uniq = [...byWallet.values()].sort((a, b) => a.tokens - b.tokens);
    let best: Trade[] = [];
    for (let a = 0; a < uniq.length; a++) {
      const set = [uniq[a]];
      for (let b = a + 1; b < uniq.length; b++) if ((uniq[b].tokens - uniq[a].tokens) / uniq[a].tokens * 100 <= tolerancePct) set.push(uniq[b]);
      if (set.length > best.length) best = set;
    }
    if (best.length >= 2) {
      const lo = best[0].tokens, hi = best[best.length - 1].tokens;
      out.push({ at: best[0].at, wallets: best.map((t) => t.wallet), trades: best, usd: best.reduce((s, t) => s + t.usd, 0), spreadPct: lo ? ((hi - lo) / lo) * 100 : 0 });
    }
    i = j + 1;
  }
  return out.sort((a, b) => b.at - a.at);
}

export interface FlowSummary { buys: number; sells: number; buyUsd: number; sellUsd: number; netUsd: number; wallets: number; whales: number; clusters: number; spanMin: number }
export function flowSummary(trades: Trade[]): FlowSummary {
  const th = whaleThreshold(trades);
  const buy = trades.filter((t) => t.kind === "buy"), sell = trades.filter((t) => t.kind === "sell");
  const buyUsd = buy.reduce((s, t) => s + t.usd, 0), sellUsd = sell.reduce((s, t) => s + t.usd, 0);
  const span = trades.length > 1 ? (trades[0].at - trades[trades.length - 1].at) / 60_000 : 0;
  return { buys: buy.length, sells: sell.length, buyUsd, sellUsd, netUsd: buyUsd - sellUsd, wallets: new Set(trades.map((t) => t.wallet)).size, whales: trades.filter((t) => t.usd >= th).length, clusters: multiWallet(trades).length, spanMin: span };
}
