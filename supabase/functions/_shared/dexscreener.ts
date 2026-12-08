import type { MarketData } from "./types.ts";

// deno-lint-ignore no-explicit-any
type Pair = any;

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;

/** Elige el par con más liquidez y lo convierte a nuestro formato. */
export function parsePairs(pairs: Pair[]): MarketData | null {
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const sorted = [...pairs].sort((a, b) => (num(b?.liquidity?.usd) ?? 0) - (num(a?.liquidity?.usd) ?? 0));
  const p = sorted[0];
  return {
    pairAddress: String(p.pairAddress ?? ""),
    dexId: String(p.dexId ?? ""),
    allDexIds: [...new Set(pairs.map((x) => String(x?.dexId ?? "")).filter(Boolean))],
    priceUsd: num(p.priceUsd),
    marketCapUsd: num(p.marketCap) ?? num(p.fdv),
    liquidityUsd: num(p?.liquidity?.usd),
    volume24hUsd: num(p?.volume?.h24),
    buys24h: num(p?.txns?.h24?.buys),
    sells24h: num(p?.txns?.h24?.sells),
    pairCreatedAt: num(p.pairCreatedAt),
    name: p?.baseToken?.name ?? null,
    symbol: p?.baseToken?.symbol ?? null,
  };
}

export async function fetchMarket(mint: string): Promise<MarketData | null> {
  const res = await fetch(`https://api.dexscreener.com/token-pairs/v1/solana/${mint}`);
  if (!res.ok) throw new Error(`DexScreener respondió ${res.status}`);
  return parsePairs(await res.json());
}
