// Estadísticas del par en GeckoTerminal (sin clave): compras, ventas, compradores y vendedores por franja.
import { geckoFetch } from "./gecko";

export type Win = "m5" | "m15" | "m30" | "h1" | "h6" | "h24";
export interface PoolStats {
  at: number;
  tx: Partial<Record<Win, { buys: number; sells: number; buyers: number; sellers: number }>>;
  volume: Partial<Record<Win, number>>;
  reserveUsd: number | null;
}

// deno-lint-ignore no-explicit-any
export function parsePool(body: any): PoolStats {
  const a = body?.data?.attributes ?? {};
  const tx: PoolStats["tx"] = {};
  const volume: PoolStats["volume"] = {};
  for (const w of ["m5", "m15", "m30", "h1", "h6", "h24"] as Win[]) {
    const t = a.transactions?.[w];
    if (t) tx[w] = { buys: +t.buys || 0, sells: +t.sells || 0, buyers: +t.buyers || 0, sellers: +t.sellers || 0 };
    if (a.volume_usd?.[w] != null) volume[w] = +a.volume_usd[w] || 0;
  }
  return { at: Date.now(), tx, volume, reserveUsd: a.reserve_in_usd != null ? +a.reserve_in_usd : null };
}

const cache = new Map<string, PoolStats>();
export async function fetchPool(pool: string, maxAgeMs = 60_000): Promise<PoolStats> {
  const hit = cache.get(pool);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit;
  const res = await geckoFetch(`https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}`);
  if (!res.ok) throw new Error(`GeckoTerminal respondió ${res.status}`);
  const s = parsePool(await res.json());
  cache.set(pool, s);
  return s;
}
