// Wallets seguidas: apunta cuándo operan en tus monedas.
import { useEffect } from "react";
import { useApp } from "./AppContext";
import { fetchTrades, type Trade } from "./trades";
import type { AppState, WalletGap, WalletHit } from "./types";

/** Cada cuánto se miran las operaciones de tus monedas cuando sigues alguna wallet. */
export const WATCH_EVERY_MS = 2 * 60_000;

/**
 * Minutos sin cubrir entre la vuelta anterior y la más antigua de las operaciones recibidas
 * (la API gratis solo da las últimas 300). null si no hay hueco o no se puede saber.
 */
export function coverageGapMin(trades: Trade[], prevCheckAt: number | null): number | null {
  if (prevCheckAt == null || trades.length < 300) return null; // con menos de 300 tenemos todas las del día
  const oldest = Math.min(...trades.map((t) => t.at));
  return oldest > prevCheckAt ? (oldest - prevCheckAt) / 60_000 : null;
}

export function recordGap(s: AppState, mint: string, missedMin: number, now = Date.now()): AppState {
  const prev = s.walletGaps?.[mint];
  const g: WalletGap = { at: now, missedMin, count: (prev?.count ?? 0) + 1, totalMin: (prev?.totalMin ?? 0) + missedMin };
  return { ...s, walletGaps: { ...(s.walletGaps ?? {}), [mint]: g } };
}

/** Añade al estado las operaciones nuevas de wallets seguidas. Devuelve el mismo estado si no hay nada nuevo. */
export function recordHits(s: AppState, mint: string, trades: Trade[]): AppState {
  const follow = s.wallets ?? {};
  if (!Object.keys(follow).length) return s;
  const cur = s.walletHits?.[mint] ?? [];
  const seen = new Set(cur.map((h) => h.tx + h.wallet));
  const fresh: WalletHit[] = trades
    .filter((t) => follow[t.wallet] && !seen.has(t.tx + t.wallet))
    .map((t) => ({ wallet: t.wallet, at: t.at, kind: t.kind, usd: t.usd, tx: t.tx }));
  if (!fresh.length) return s;
  const list = [...cur, ...fresh].sort((a, b) => a.at - b.at).slice(-200);
  return { ...s, walletHits: { ...(s.walletHits ?? {}), [mint]: list } };
}

/** Resumen por wallet de lo que ha hecho en una moneda. */
export function hitsByWallet(hits: WalletHit[]) {
  const m = new Map<string, { wallet: string; buys: number; sells: number; buyUsd: number; sellUsd: number; last: number }>();
  for (const h of hits) {
    const x = m.get(h.wallet) ?? { wallet: h.wallet, buys: 0, sells: 0, buyUsd: 0, sellUsd: 0, last: 0 };
    if (h.kind === "buy") { x.buys++; x.buyUsd += h.usd; } else { x.sells++; x.sellUsd += h.usd; }
    x.last = Math.max(x.last, h.at);
    m.set(h.wallet, x);
  }
  return [...m.values()].sort((a, b) => b.last - a.last);
}

/**
 * Vigilancia en segundo plano: cada 2 minutos, con la app abierta, mira las últimas operaciones
 * de tus monedas activas y apunta las de wallets seguidas. Solo funciona si sigues alguna wallet.
 * Si entre dos vueltas hubo más de 300 operaciones, apunta el hueco para avisarte.
 */
export function useWalletWatch() {
  const { getState, update, isLeader } = useApp();
  useEffect(() => {
    let alive = true;
    const lastCheck = new Map<string, number>();
    const run = async () => {
      const s = getState();
      if (!isLeader() || !Object.keys(s.wallets ?? {}).length || document.visibilityState !== "visible") return;
      for (const t of Object.values(s.tokens)) {
        if (!alive) return;
        if (!t.active || !t.pairAddress) continue;
        try {
          const trades = await fetchTrades(t.pairAddress, 60_000);
          const gap = coverageGapMin(trades, lastCheck.get(t.mint) ?? null);
          lastCheck.set(t.mint, Date.now());
          update((st) => {
            const next = recordHits(st, t.mint, trades);
            return gap != null && gap >= 0.5 ? recordGap(next, t.mint, gap) : next;
          });
        } catch { /* se reintenta en la siguiente vuelta */ }
      }
    };
    const first = setTimeout(run, 20_000);
    const timer = setInterval(run, WATCH_EVERY_MS);
    return () => { alive = false; clearTimeout(first); clearInterval(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
