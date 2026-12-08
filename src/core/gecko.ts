// Velas históricas de GeckoTerminal (sin clave, desde tu navegador: ~5 llamadas por minuto).
// Sirven para recuperar lo que hizo el precio mientras la app estaba cerrada.

export interface Candle {
  at: number; // milisegundos, inicio de la vela
  open: number;
  high: number;
  low: number;
  close: number;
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
    .map(([t, o, h, l, c]) => ({ at: t * 1000, open: +o, high: +h, low: +l, close: +c }))
    .filter((c) => [c.open, c.high, c.low, c.close].every((x) => Number.isFinite(x) && x > 0))
    .sort((a, b) => a.at - b.at);
}

/** Velas con el precio de la moneda en la moneda de cotización (SOL) desde `since`. */
export async function fetchCandlesSol(pool: string, since: number, now: number): Promise<{ candles: Candle[]; stepMs: number }> {
  const { timeframe, aggregate, stepMs } = timeframeFor(now - since);
  const limit = Math.min(1000, Math.ceil((now - since) / stepMs) + 1);
  const url = `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool}/ohlcv/${timeframe}` +
    `?aggregate=${aggregate}&limit=${limit}&currency=token&token=base`;
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`GeckoTerminal respondió ${res.status}`);
  return { candles: parseOhlcv(await res.json()).filter((c) => c.at + stepMs > since), stepMs };
}
