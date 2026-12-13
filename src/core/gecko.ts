// Velas históricas de GeckoTerminal (sin clave, desde tu navegador: ~5 llamadas por minuto).
// Sirven para recuperar lo que hizo el precio mientras la app estaba cerrada.

import { netFetch } from "./net";

// Todas las llamadas a GeckoTerminal pasan por esta cola: una cada 2,5 s como mínimo (límite gratis).
// Si aun así responde 429, espera 20 s y reintenta (hasta 2 veces); el estado se ve arriba.
let chain: Promise<unknown> = Promise.resolve();
let lastCall = 0;
export function geckoFetch(url: string): Promise<Response> {
  const run = chain.then(async () => {
    const wait = lastCall + 2500 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastCall = Date.now();
    return netFetch(url, { headers: { accept: "application/json" } }, { source: "gecko", retries: 2, rateLimitWaitMs: 20_000 })
      .finally(() => { lastCall = Date.now(); });
  });
  chain = run.catch(() => undefined);
  return run;
}

export interface Candle {
  at: number; // milisegundos, inicio de la vela
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number; // volumen de la vela en USD
}

/** Elige el tamaño de vela para cubrir el hueco con una sola llamada (máximo 1000 velas). */
export function timeframeFor(gapMs: number): { timeframe: "minute" | "hour"; aggregate: number; stepMs: number } {
  const MIN = 60_000;
  if (gapMs <= 1000 * MIN) return { timeframe: "minute", aggregate: 1, stepMs: MIN };
  if (gapMs <= 1000 * 5 * MIN) return { timeframe: "minute", aggregate: 5, stepMs: 5 * MIN };
  if (gapMs <= 1000 * 15 * MIN) return { timeframe: "minute", aggregate: 15, stepMs: 15 * MIN };
  return { timeframe: "hour", aggregate: 1, stepMs: 60 * MIN };
}

// deno-lint-ignore no-explicit-any
export function parseOhlcv(body: any): Candle[] {
  const list: number[][] = body?.data?.attributes?.ohlcv_list ?? [];
  return list
    .map(([t, o, h, l, c, v]) => ({ at: t * 1000, open: +o, high: +h, low: +l, close: +c, volume: Number.isFinite(+v) ? +v : 0 }))
    .filter((c) => [c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x) && x > 0))
    .sort((a, b) => a.at - b.at);
}

/** Velas con el precio de la moneda en la moneda de cotización (SOL) desde `since`. */
export async function fetchCandlesSol(pool: string, since: number, now: number): Promise<{ candles: Candle[]; stepMs: number }> {
  const { timeframe, aggregate, stepMs } = timeframeFor(now - since);
  const limit = Math.min(1000, Math.ceil((now - since) / stepMs) + 1);
  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${timeframe}` +
    `?aggregate=${aggregate}&limit=${limit}&currency=token&token=base`;
  const res = await geckoFetch(url);
  if (!res.ok) throw new Error(`GeckoTerminal respondió ${res.status}`);
  return { candles: parseOhlcv(await res.json()).filter((c) => c.at + stepMs > since), stepMs };
}

export type ChartTf = "1m" | "5m" | "15m" | "1h";
export const TF_MS: Record<ChartTf, number> = { "1m": 60_000, "5m": 300_000, "15m": 900_000, "1h": 3_600_000 };

/** Últimas velas (precio en SOL) para el gráfico de la ficha. */
export async function fetchRecentCandles(pool: string, tf: ChartTf, limit = 300): Promise<Candle[]> {
  const [timeframe, aggregate] = tf === "1h" ? ["hour", 1] : ["minute", parseInt(tf)];
  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${timeframe}` +
    `?aggregate=${aggregate}&limit=${limit}&currency=token&token=base`;
  const res = await geckoFetch(url);
  if (res.status === 429) throw new Error("GeckoTerminal pide esperar un minuto (límite gratis).");
  if (!res.ok) throw new Error(`GeckoTerminal respondió ${res.status}`);
  return parseOhlcv(await res.json());
}

/** Actualiza la última vela con un precio en vivo (o abre una nueva). */
export function applyLive(candles: Candle[], at: number, priceSol: number, stepMs: number): Candle[] {
  const start = Math.floor(at / stepMs) * stepMs;
  const last = candles[candles.length - 1];
  if (last && last.at === start) {
    return [...candles.slice(0, -1), { ...last, high: Math.max(last.high, priceSol), low: Math.min(last.low, priceSol), close: priceSol }];
  }
  if (last && last.at > start) return candles;
  const open = last?.close ?? priceSol;
  return [...candles, { at: start, open, high: Math.max(open, priceSol), low: Math.min(open, priceSol), close: priceSol }];
}

// Caché compartida de velas por par y temporalidad (el límite gratis de GeckoTerminal es ~5 llamadas/min).
const candleCache = new Map<string, { at: number; candles: Candle[] }>();
export async function candlesCached(pool: string, tf: ChartTf, maxAgeMs = 90_000): Promise<Candle[]> {
  const key = `${pool}:${tf}`;
  const hit = candleCache.get(key);
  if (hit && Date.now() - hit.at < maxAgeMs) return hit.candles;
  const c = await fetchRecentCandles(pool, tf);
  candleCache.set(key, { at: Date.now(), candles: c });
  return c;
}
export const peekCandles = (pool: string, tf: ChartTf) => candleCache.get(`${pool}:${tf}`)?.candles ?? null;

/** Velas de un tramo pasado (para el modo repetición): hasta 1000 velas que empiezan en `fromMs`. */
export async function fetchCandlesFrom(pool: string, tf: ChartTf, fromMs: number, now = Date.now()): Promise<Candle[]> {
  const [timeframe, aggregate] = tf === "1h" ? ["hour", 1] : ["minute", parseInt(tf)];
  const before = Math.min(now, fromMs + 1000 * TF_MS[tf]);
  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${timeframe}` +
    `?aggregate=${aggregate}&limit=1000&before_timestamp=${Math.floor(before / 1000)}&currency=token&token=base`;
  const res = await geckoFetch(url);
  if (res.status === 429) throw new Error("GeckoTerminal pide esperar un minuto (límite gratis).");
  if (!res.ok) throw new Error(`GeckoTerminal respondió ${res.status}`);
  return parseOhlcv(await res.json()).filter((c) => c.at >= fromMs);
}
