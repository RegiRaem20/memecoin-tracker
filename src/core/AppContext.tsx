import { snapCheck } from "./calibrate";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { fetchMarket as fetchMarketRaw, fetchMarkets as fetchMarketsRaw } from "../../supabase/functions/_shared/dexscreener.ts";
import { fetcherFor } from "./net";
import { detectPhase, detectProtocol } from "../../supabase/functions/_shared/protocol.ts";
import { isSolanaAddress } from "../../supabase/functions/_shared/base58.ts";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { openOrders, paperPortfolio, processOrders } from "./engine";
import { fetchCandlesSol } from "./gecko";
import { daysFromCandles, fetchDailyUsd, mergeDays } from "./daily";
import { deathMeter, fingerprint } from "./library";
import { addLivePoint, mergeRecovered, pointFromMarket } from "./history";
import { isWriteBlocked, loadStateSafe, parseState, saveState, serialize, unblockWrites } from "./storage";
import { askPersistence, BACKUP_EVERY_MS, getBackup, listBackups, saveBackup } from "./backup";
import type { AppState, Point, Token } from "./types";

const dexFetch = fetcherFor("dexscreener", { retries: 1, timeoutMs: 10_000 });
const fetchMarkets = (mints: string[]) => fetchMarketsRaw(mints, dexFetch);
const fetchMarket = (mint: string) => fetchMarketRaw(mint, dexFetch);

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
  /** Texto guardado que no se pudo leer al abrir (null si todo fue bien). Mientras exista, no se guarda nada. */
  damaged: string | null;
  /** Decide qué hacer con los datos dañados: empezar de cero (quedan en una copia de rescate). */
  discardDamaged: () => void;
  /** Sustituye los datos por una copia (guarda antes una copia de lo que había). */
  replaceState: (s: AppState) => Promise<void>;
  restoreBackup: (at: number) => Promise<void>;
  /** true = esta pestaña es la que trabaja; false = la app está abierta en otra pestaña. */
  leader: boolean | null;
  isLeader: () => boolean;
  takeOver: () => void;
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
  const [initial] = useState(() => loadStateSafe());
  const [state, setState] = useState<AppState>(initial.state);
  const [damaged, setDamaged] = useState<string | null>(initial.damaged);
  const [leader, setLeader] = useState<boolean | null>(typeof navigator !== "undefined" && navigator.locks ? null : true);
  const leaderRef = useRef(leader);
  leaderRef.current = leader;
  const lastBackup = useRef<number>(Date.now()); // se ajusta al leer las copias existentes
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
      // Solo guarda la pestaña que trabaja: dos pestañas guardando a la vez se pisarían.
      if (leaderRef.current) setStorageError(saveState(next));
      stateRef.current = next;
      return next;
    });
  }, []);

  // Copia automática cada hora (en IndexedDB), solo desde la pestaña que trabaja.
  useEffect(() => {
    if (!leader) return;
    const tick = async () => {
      if (isWriteBlocked() || Date.now() - lastBackup.current < BACKUP_EVERY_MS) return;
      const s = stateRef.current;
      if (!Object.keys(s.tokens).length && !s.paper.fills.length) return;
      lastBackup.current = Date.now();
      await saveBackup(serialize(s), "auto", Object.keys(s.tokens).length).catch(() => undefined);
    };
    listBackups()
      .then((l) => { lastBackup.current = l.find((b) => b.reason === "auto")?.at ?? 0; })
      .catch(() => { lastBackup.current = 0; })
      .then(tick);
    const t = setInterval(tick, 5 * 60_000);
    return () => clearInterval(t);
  }, [leader]);

  // Al abrir: pedir al navegador que no borre los datos y, si estaban dañados, guardarlos aparte.
  useEffect(() => {
    askPersistence();
    if (initial.damaged) saveBackup(initial.damaged, "rescate", 0).catch(() => undefined);
  }, [initial]);

  // Una sola pestaña trabajando a la vez (Web Locks). Las demás muestran un aviso.
  const releaseLock = useRef<(() => void) | null>(null);
  const acquire = useCallback((steal: boolean) => {
    if (!navigator.locks) return;
    navigator.locks.request("memecoin-tracker-pestana", steal ? { steal: true } : { ifAvailable: true }, async (lock) => {
      if (!lock) { setLeader(false); return; }
      // Al pasar a ser la pestaña que trabaja, leer lo último que guardó la otra.
      const fresh = loadStateSafe();
      if (!fresh.damaged) { stateRef.current = fresh.state; setState(fresh.state); }
      setLeader(true);
      await new Promise<void>((r) => { releaseLock.current = r; });
    }).catch(() => setLeader(false)); // otra pestaña tomó el control
  }, []);
  useEffect(() => {
    acquire(false);
    return () => { releaseLock.current?.(); releaseLock.current = null; };
  }, [acquire]);
  const takeOver = useCallback(() => acquire(true), [acquire]);

  const discardDamaged = useCallback(() => {
    unblockWrites();
    setDamaged(null);
    update((s) => s);
  }, [update]);

  const replaceState = useCallback(async (s: AppState) => {
    const cur = stateRef.current;
    if (!isWriteBlocked()) await saveBackup(serialize(cur), "antes-de-restaurar", Object.keys(cur.tokens).length).catch(() => undefined);
    unblockWrites();
    setDamaged(null);
    update(() => s);
  }, [update]);

  const restoreBackup = useCallback(async (at: number) => {
    const json = await getBackup(at);
    const s = json ? parseState(json) : null;
    if (!s) throw new Error("Esa copia no se puede leer.");
    await replaceState(s);
  }, [replaceState]);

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
    if (!leader) return;
    const last = previousVisit.current;
    (async () => {
      if (last && Date.now() - last > CATCH_UP_AFTER_MS) await runCatchUp(last);
      await refresh().catch(() => undefined);
    })();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") refresh().catch(() => undefined);
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [refresh, runCatchUp, leader]);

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
    <AppCtx.Provider value={{ state, markets, lastRefresh, previousVisit: previousVisit.current, catchUp, storageError, update, getState: () => stateRef.current, addToken, refresh, syncDaily,
      damaged, discardDamaged, replaceState, restoreBackup, leader, isLeader: () => !!leaderRef.current, takeOver }}>
      {children}
    </AppCtx.Provider>
  );
}
