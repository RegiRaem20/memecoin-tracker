import { snapCheck } from "./calibrate";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { fetchMarket, fetchMarkets } from "../../supabase/functions/_shared/dexscreener.ts";
import { detectPhase, detectProtocol } from "../../supabase/functions/_shared/protocol.ts";
import { isSolanaAddress } from "../../supabase/functions/_shared/base58.ts";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { openOrders, paperPortfolio, processOrders } from "./engine";
import { fetchCandlesSol } from "./gecko";
import { daysFromCandles, fetchDailyUsd, mergeDays } from "./daily";
import { deathMeter, fingerprint } from "./library";
import { addLivePoint, mergeRecovered, pointFromMarket } from "./history";
import { loadState, saveState } from "./storage";
import type { AppState, Point, Token } from "./types";

const REFRESH_MS = 15_000; // DexScreener permite ~300 llamadas/min; una cada 15 s es de sobra
const CATCH_UP_AFTER_MS = 3 * 60_000;
const GECKO_SPACING_MS = 13_000; // GeckoTerminal sin clave: ~5 llamadas por minuto

export interface CatchUp {
  running: boolean;
  done: number;
  total: number;
  filled: number;
  since: number | null;
  errors: string[];
}

interface Ctx {
  state: AppState;
  markets: Map<string, MarketData>;
  lastRefresh: number | null;
  previousVisit: number | null;
  catchUp: CatchUp;
  storageError: string | null;
  update: (fn: (s: AppState) => AppState) => void;
  getState: () => AppState;
  addToken: (mint: string) => Promise<void>;
  refresh: () => Promise<Map<string, MarketData>>;
  /** Descarga las velas diarias de una moneda y actualiza su registro diario. */
  syncDaily: (mint: string, force?: boolean) => Promise<void>;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;

/** Monedas que hay que vigilar: las seguidas y las que tienen práctica abierta. */
function watched(s: AppState): string[] {
  const p = paperPortfolio(s);
  return [...new Set([
    ...Object.values(s.tokens).filter((t) => t.active).map((t) => t.mint),
    ...p.positions.map((x) => x.mint),
    ...openOrders(s).map((o) => o.mint),
  ])].filter((m) => s.tokens[m]);
}

function withMarket(t: Token, m: MarketData): Token {
  return {
    ...t,
    symbol: m.symbol ?? t.symbol,
    name: m.name ?? t.name,
    protocol: detectProtocol(t.mint, m.allDexIds),
    phase: detectPhase(m.allDexIds),
    pairAddress: m.pairAddress || t.pairAddress,
    pairCreatedAt: m.pairCreatedAt ?? t.pairCreatedAt,
    imageUrl: m.extra?.imageUrl ?? t.imageUrl ?? null,
    headerUrl: m.extra?.headerUrl ?? t.headerUrl ?? null,
  };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AppState>(() => loadState());
  const [markets, setMarkets] = useState<Map<string, MarketData>>(new Map());
  const [lastRefresh, setLastRefresh] = useState<number | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [catchUp, setCatchUp] = useState<CatchUp>({ running: false, done: 0, total: 0, filled: 0, since: null, errors: [] });
  const previousVisit = useRef<number | null>(state.lastRunAt ? new Date(state.lastRunAt).getTime() : null);
  const stateRef = useRef(state);
  stateRef.current = state;

  const update = useCallback((fn: (s: AppState) => AppState) => {
    setState((prev) => {
      const next = fn(prev);
      setStorageError(saveState(next));
      stateRef.current = next;
      return next;
    });
  }, []);

  /** Precio en vivo de todo lo vigilado (DexScreener, una llamada por cada 30 monedas). */
  const refresh = useCallback(async () => {
    const mints = watched(stateRef.current);
    if (!mints.length) {
      update((s) => ({ ...s, lastRunAt: new Date().toISOString() }));
      return new Map<string, MarketData>();
    }
    const fresh = await fetchMarkets(mints);
    const now = Date.now();
    setMarkets((prev) => new Map([...prev, ...fresh]));
    setLastRefresh(now);
    update((s) => {
      let next: AppState = { ...s, tokens: { ...s.tokens }, history: { ...s.history }, lastRunAt: new Date(now).toISOString() };
      for (const [mint, m] of fresh) {
        if (!next.tokens[mint]) continue;
        next.tokens[mint] = withMarket(next.tokens[mint], m);
        next.history[mint] = addLivePoint(next.history[mint] ?? [], pointFromMarket(now, m));
        if (!next.prints?.[mint]) next.prints = { ...(next.prints ?? {}), [mint]: fingerprint(next.tokens[mint], m, now) };
        if (!next.checkSnaps?.[mint]) next.checkSnaps = { ...(next.checkSnaps ?? {}), [mint]: snapCheck(next.tokens[mint], m, now) };
        // Medidor de muerte: si muere, va al cementerio con su huella.
        const tk = next.tokens[mint];
        if (!next.graves?.[mint] && now - new Date(tk.addedAt).getTime() > 3600_000) {
          const d = deathMeter(m, next.history[mint], next.daily?.[mint] ?? [], next.onchain?.[mint] ?? []);
          if (d.level === "muerta") {
            const pts = next.history[mint];
            next.graves = { ...(next.graves ?? {}), [mint]: {
              mint, symbol: tk.symbol, name: tk.name, imageUrl: tk.imageUrl ?? null, diedAt: now, reasons: d.reasons,
              print: next.prints?.[mint] ?? null, peakMc: Math.max(0, ...pts.map((p) => p[3] ?? 0)) || null, lastMc: m.marketCapUsd, addedAt: tk.addedAt,
            } };
          }
        }
        if (m.priceSol) {
          const p = m.priceSol;
          [next] = processOrders(next, mint, [{ at: now, open: p, high: p, low: p, close: p }], m, false);
        }
      }
      return next;
    });
    return fresh;
  }, [update]);

  /** Al abrir la app tras un tiempo cerrada: velas del hueco y órdenes que se cruzaron. */
  const runCatchUp = useCallback(async (since: number) => {
    const mints = watched(stateRef.current).filter((m) => stateRef.current.tokens[m].pairAddress);
    if (!mints.length) return;
    setCatchUp({ running: true, done: 0, total: mints.length, filled: 0, since, errors: [] });
    const current = await fetchMarkets(mints).catch(() => new Map<string, MarketData>());
    // Mostrar ya los datos actuales (liquidez, volumen...) mientras se recupera el hueco.
    if (current.size) {
      setMarkets((prev) => new Map([...prev, ...current]));
      setLastRefresh(Date.now());
    }
    const recoveredFills = () => stateRef.current.paper.fills.filter((f) => f.recovered && new Date(f.at).getTime() >= since - 60_000).length;
    const errors: string[] = [];
    for (let i = 0; i < mints.length; i++) {
      const mint = mints[i];
      const t = stateRef.current.tokens[mint];
      const m = current.get(mint);
      try {
        if (!m?.priceSol) throw new Error("sin precio en SOL");
        const { candles } = await fetchCandlesSol(t.pairAddress!, since, Date.now());
        const usdPerSol = m.priceUsd != null ? m.priceUsd / m.priceSol : null;
        const mcPerSol = m.marketCapUsd != null ? m.marketCapUsd / m.priceSol : null;
        const recovered: Point[] = candles.map((c) => [
          c.at, usdPerSol == null ? null : c.close * usdPerSol, c.close, mcPerSol == null ? null : c.close * mcPerSol, null, null, 1,
        ]);
        update((s) => {
          const [next] = processOrders(s, mint, candles, m, true);
          return { ...next, history: { ...next.history, [mint]: mergeRecovered(next.history[mint] ?? [], recovered) } };
        });
      } catch (e) {
        errors.push(`${t.symbol ?? mint.slice(0, 6)}: ${e instanceof Error ? e.message : String(e)}`);
      }
      setCatchUp({ running: i < mints.length - 1, done: i + 1, total: mints.length, filled: recoveredFills(), since, errors: [...errors] });
      if (i < mints.length - 1) await new Promise((r) => setTimeout(r, GECKO_SPACING_MS));
    }
  }, [update]);

  useEffect(() => {
    const last = previousVisit.current;
    (async () => {
      if (last && Date.now() - last > CATCH_UP_AFTER_MS) await runCatchUp(last);
      await refresh().catch(() => undefined);
    })();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh().catch(() => undefined);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh, runCatchUp]);

  const dailySynced = useRef(new Map<string, number>());
  const syncDaily = useCallback(async (mint: string, force = false) => {
    const t = stateRef.current.tokens[mint];
    if (!t?.pairAddress) return;
    const lastSync = dailySynced.current.get(mint) ?? 0;
    if (!force && Date.now() - lastSync < 30 * 60_000) return;
    dailySynced.current.set(mint, Date.now());
    const candles = await fetchDailyUsd(t.pairAddress);
    const m = markets.get(mint);
    const h = stateRef.current.history[mint] ?? [];
    const lastP = [...h].reverse().find((p) => p[1] != null && p[3] != null);
    const supply = m?.marketCapUsd && m.priceUsd ? m.marketCapUsd / m.priceUsd : lastP ? (lastP[3] as number) / (lastP[1] as number) : null;
    const days = daysFromCandles(candles, supply);
    update((s) => ({ ...s, daily: { ...(s.daily ?? {}), [mint]: mergeDays(s.daily?.[mint] ?? [], days) } }));
  }, [markets, update]);

  const addToken = useCallback(async (raw: string) => {
    const mint = raw.trim();
    if (!isSolanaAddress(mint)) throw new Error("Eso no parece un contrato de Solana.");
    const m = await fetchMarket(mint);
    if (!m) throw new Error("DexScreener no tiene datos de esta moneda (¿contrato correcto?).");
    const now = Date.now();
    setMarkets((prev) => new Map(prev).set(mint, m));
    update((s) => {
      const base: Token = s.tokens[mint] ?? {
        mint, symbol: null, name: null, protocol: "otro", phase: "desconocida", pairAddress: null, pairCreatedAt: null,
        addedAt: new Date(now).toISOString(), active: true,
      };
      return {
        ...s,
        tokens: { ...s.tokens, [mint]: { ...withMarket(base, m), active: true } },
        history: { ...s.history, [mint]: addLivePoint(s.history[mint] ?? [], pointFromMarket(now, m)) },
        prints: s.prints?.[mint] ? s.prints : { ...(s.prints ?? {}), [mint]: fingerprint(withMarket(base, m), m, now) },
        checkSnaps: s.checkSnaps?.[mint] ? s.checkSnaps : { ...(s.checkSnaps ?? {}), [mint]: snapCheck(withMarket(base, m), m, now) },
      };
    });
  }, [update]);

  return (
    <AppCtx.Provider value={{ state, markets, lastRefresh, previousVisit: previousVisit.current, catchUp, storageError, update, getState: () => stateRef.current, addToken, refresh, syncDaily }}>
      {children}
    </AppCtx.Provider>
  );
}
