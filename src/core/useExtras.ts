import { useEffect, useState } from "react";
import { useApp } from "./AppContext";
import { fetchPool, type PoolStats } from "./pool";
import { fetchTrades, type Trade } from "./trades";
import { recordHits } from "./wallets";
import { fetchOnchain, type OnchainSnapshot } from "./solana";
import type { Token } from "./types";

/** Carga los datos on-chain (RPC pública) y las estadísticas del par (GeckoTerminal) de la ficha abierta. */
export function useExtras(t: Token | undefined) {
  const { update } = useApp();
  const [onchain, setOnchain] = useState<OnchainSnapshot | null>(null);
  const [pool, setPool] = useState<PoolStats | null>(null);
  const [onchainError, setOnchainError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [tradesError, setTradesError] = useState<string | null>(null);
  const mint = t?.mint, pair = t?.pairAddress ?? null;

  const loadOnchain = async () => {
    if (!mint) return;
    setLoading(true);
    try {
      const s = await fetchOnchain(mint, pair);
      setOnchain(s);
      setOnchainError(null);
      update((st) => {
        const list = st.onchain?.[mint] ?? [];
        const last = list[list.length - 1];
        if (last && s.at - last.at < 10 * 60_000) return st;
        const point = { at: s.at, top10Pct: s.top10Pct, top1Pct: s.top1Pct, mintRevoked: !s.mintAuthority, freezeRevoked: !s.freezeAuthority };
        return { ...st, onchain: { ...(st.onchain ?? {}), [mint]: [...list, point].slice(-300) } };
      });
    } catch (e) {
      setOnchainError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setOnchain(null);
    setPool(null);
    setTrades([]);
    if (!mint) return;
    // Feed de operaciones: se van acumulando mientras la ficha está abierta (la API da las últimas 300).
    const loadTrades = () => pair && fetchTrades(pair).then((list) => {
      setTradesError(null);
      update((st) => recordHits(st, mint, list));
      setTrades((cur) => {
        const seen = new Set(cur.map((x) => x.id));
        const fresh = list.filter((x) => !seen.has(x.id));
        return fresh.length ? [...fresh, ...cur].sort((a, b) => b.at - a.at).slice(0, 1500) : cur;
      });
    }).catch((e) => setTradesError(e instanceof Error ? e.message : String(e)));
    loadTrades();
    const c = setInterval(() => document.visibilityState === "visible" && loadTrades(), 20_000);
    loadOnchain();
    const loadPool = () => pair && fetchPool(pair).then(setPool).catch(() => undefined);
    loadPool();
    const a = setInterval(() => document.visibilityState === "visible" && loadOnchain(), 10 * 60_000);
    const b = setInterval(() => document.visibilityState === "visible" && loadPool(), 2 * 60_000);
    return () => { clearInterval(a); clearInterval(b); clearInterval(c); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mint, pair]);

  return { onchain, pool, onchainError, loading, reloadOnchain: loadOnchain, trades, tradesError };
}
