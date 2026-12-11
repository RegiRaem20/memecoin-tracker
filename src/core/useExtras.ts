import { useEffect, useState } from "react";
import { useApp } from "./AppContext";
import { fetchPool, type PoolStats } from "./pool";
import { fetchOnchain, type OnchainSnapshot } from "./solana";
import type { Token } from "./types";

/** Carga los datos on-chain (RPC pública) y las estadísticas del par (GeckoTerminal) de la ficha abierta. */
export function useExtras(t: Token | undefined) {
  const { update } = useApp();
  const [onchain, setOnchain] = useState<OnchainSnapshot | null>(null);
  const [pool, setPool] = useState<PoolStats | null>(null);
  const [onchainError, setOnchainError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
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
    if (!mint) return;
    loadOnchain();
    const loadPool = () => pair && fetchPool(pair).then(setPool).catch(() => undefined);
    loadPool();
    const a = setInterval(() => document.visibilityState === "visible" && loadOnchain(), 10 * 60_000);
    const b = setInterval(() => document.visibilityState === "visible" && loadPool(), 2 * 60_000);
    return () => { clearInterval(a); clearInterval(b); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mint, pair]);

  return { onchain, pool, onchainError, loading, reloadOnchain: loadOnchain };
}
