import type { MarketData } from "./types.ts";

// deno-lint-ignore no-explicit-any
type Pair = any;

const SOL_SYMBOLS = new Set(["SOL", "WSOL"]);

const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v !== "" && Number.isFinite(Number(v)) ? Number(v) : null;

const isSolQuoted = (p: Pair) => SOL_SYMBOLS.has(String(p?.quoteToken?.symbol ?? "").toUpperCase());

/**
 * Elige el par principal y lo convierte a nuestro formato: el de más liquidez entre los que
 * cotizan contra SOL (la práctica y las velas trabajan en SOL). Solo si no hay ninguno contra SOL
 * se usa el de más liquidez de cualquier tipo.
 */
export function parsePairs(pairs: Pair[]): MarketData | null {
  if (!Array.isArray(pairs) || pairs.length === 0) return null;
  const byLiq = (a: Pair, b: Pair) => (num(b?.liquidity?.usd) ?? 0) - (num(a?.liquidity?.usd) ?? 0);
  const sol = pairs.filter(isSolQuoted).sort(byLiq);
  const p = sol[0] ?? [...pairs].sort(byLiq)[0];
  return {
    pairAddress: String(p.pairAddress ?? ""),
    dexId: String(p.dexId ?? ""),
    allDexIds: [...new Set(pairs.map((x) => String(x?.dexId ?? "")).filter(Boolean))],
    priceUsd: num(p.priceUsd),
    priceSol: isSolQuoted(p) ? num(p.priceNative) : null,
    marketCapUsd: num(p.marketCap) ?? num(p.fdv),
    liquidityUsd: num(p?.liquidity?.usd),
    volume24hUsd: num(p?.volume?.h24),
    buys24h: num(p?.txns?.h24?.buys),
    sells24h: num(p?.txns?.h24?.sells),
    extra: {
      volumeH1: num(p?.volume?.h1),
      volumeM5: num(p?.volume?.m5),
      buysH1: num(p?.txns?.h1?.buys),
      sellsH1: num(p?.txns?.h1?.sells),
      socials: [
        ...(Array.isArray(p?.info?.socials) ? p.info.socials.map((x: { type?: string }) => String(x?.type ?? "").toLowerCase()).filter(Boolean) : []),
        ...(Array.isArray(p?.info?.websites) && p.info.websites.length ? ["website"] : []),
      ],
      boosts: num(p?.boosts?.active),
      imageUrl: typeof p?.info?.imageUrl === "string" ? p.info.imageUrl : null,
      headerUrl: typeof p?.info?.header === "string" ? p.info.header : null,
      byWindow: Object.fromEntries((["m5", "h1", "h6", "h24"] as const).map((w) => [w, {
        vol: num(p?.volume?.[w]), buys: num(p?.txns?.[w]?.buys), sells: num(p?.txns?.[w]?.sells),
      }])) as Record<"m5" | "h1" | "h6" | "h24", { vol: number | null; buys: number | null; sells: number | null }>,
    },
    change: { m5: num(p?.priceChange?.m5), h1: num(p?.priceChange?.h1), h6: num(p?.priceChange?.h6), h24: num(p?.priceChange?.h24) },
    pairCreatedAt: num(p.pairCreatedAt),
    name: p?.baseToken?.name ?? null,
    symbol: p?.baseToken?.symbol ?? null,
  };
}

export async function fetchMarket(mint: string, fetchImpl: typeof fetch = fetch): Promise<MarketData | null> {
  const res = await fetchImpl(`https://api.dexscreener.com/token-pairs/v1/solana/${mint}`);
  if (!res.ok) throw new Error(`DexScreener respondió ${res.status}`);
  return parsePairs(await res.json());
}

/**
 * Datos de mercado de varias monedas en una sola llamada (hasta 30 direcciones).
 * Gratis: no gasta créditos de Helius.
 */
export async function fetchMarkets(mints: string[], fetchImpl: typeof fetch = fetch): Promise<Map<string, MarketData>> {
  const out = new Map<string, MarketData>();
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const res = await fetchImpl(`https://api.dexscreener.com/tokens/v1/solana/${chunk.join(",")}`);
    if (!res.ok) throw new Error(`DexScreener respondió ${res.status}`);
    const pairs: Pair[] = await res.json();
    for (const [mint, list] of groupByBaseToken(pairs)) {
      const m = parsePairs(list);
      if (m) out.set(mint, m);
    }
  }
  return out;
}

export function groupByBaseToken(pairs: Pair[]): Map<string, Pair[]> {
  const g = new Map<string, Pair[]>();
  for (const p of Array.isArray(pairs) ? pairs : []) {
    const a = p?.baseToken?.address;
    if (!a) continue;
    if (!g.has(a)) g.set(a, []);
    g.get(a)!.push(p);
  }
  return g;
}
