// Llamadas a las APIs gratuitas con tiempo máximo, reintentos y estado visible.
// Si una API falla o te limita, la app reintenta sola y lo muestra arriba en vez de quedarse en blanco.
import { useSyncExternalStore } from "react";

export type Source = "dexscreener" | "gecko" | "rpc";
export const SOURCE_LABEL: Record<Source, string> = { dexscreener: "DexScreener", gecko: "GeckoTerminal", rpc: "RPC de Solana" };

export interface Health { ok: boolean; at: number; msg: string | null; failures: number }
let health: Record<Source, Health | null> = { dexscreener: null, gecko: null, rpc: null };
const listeners = new Set<() => void>();
function set(source: Source, h: Health) {
  health = { ...health, [source]: h };
  listeners.forEach((l) => l());
}
export function report(source: Source, ok: boolean, msg: string | null = null) {
  const prev = health[source];
  set(source, { ok, at: Date.now(), msg, failures: ok ? 0 : (prev?.failures ?? 0) + 1 });
}
export const getHealth = () => health;
export function useHealth() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, getHealth, getHealth);
}

export class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export interface NetOptions {
  source: Source;
  timeoutMs?: number;
  /** Reintentos ante red caída, tiempo agotado, 5xx o 429. */
  retries?: number;
  /** Espera ante un 429 si la API no dice cuánto (ms). */
  rateLimitWaitMs?: number;
  /** Para pruebas: sustituye a fetch y a la espera. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Mensaje claro para el usuario según el fallo. */
export function describe(source: Source, e: unknown): string {
  const name = SOURCE_LABEL[source];
  if (e instanceof HttpError) {
    if (e.status === 429) return `${name} pide esperar (límite gratis de llamadas)`;
    if (e.status >= 500) return `${name} tiene problemas (${e.status})`;
    return `${name} respondió ${e.status}`;
  }
  if (e instanceof DOMException && (e.name === "TimeoutError" || e.name === "AbortError")) return `${name} no responde (tiempo agotado)`;
  return `${name} no responde (¿sin conexión?)`;
}

/**
 * fetch con tiempo máximo y reintentos con espera creciente.
 * Devuelve la respuesta si es correcta (2xx); si no, lanza HttpError tras agotar los reintentos.
 */
export async function netFetch(url: string, init: RequestInit = {}, opts: NetOptions): Promise<Response> {
  const { source, timeoutMs = 12_000, retries = 2, rateLimitWaitMs = 20_000, fetchImpl = fetch, sleep = wait } = opts;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const signal = typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(timeoutMs) : undefined;
      const res = await fetchImpl(url, { ...init, signal });
      if (res.ok) { report(source, true); return res; }
      lastErr = new HttpError(res.status, `${SOURCE_LABEL[source]} respondió ${res.status}`);
      const retryable = res.status === 429 || res.status >= 500;
      report(source, false, describe(source, lastErr) + (retryable && attempt < retries ? ", reintentando…" : ""));
      if (!retryable || attempt === retries) break;
      const after = Number(res.headers.get("retry-after"));
      await sleep(res.status === 429 ? (after > 0 ? Math.min(after * 1000, 60_000) : rateLimitWaitMs) : 1000 * 2 ** attempt);
    } catch (e) {
      lastErr = e;
      report(source, false, describe(source, e) + (attempt < retries ? ", reintentando…" : ""));
      if (attempt === retries) break;
      await sleep(1000 * 2 ** attempt);
    }
  }
  const msg = describe(source, lastErr);
  report(source, false, msg);
  if (lastErr instanceof HttpError) throw new HttpError(lastErr.status, msg);
  throw new Error(msg);
}

/** fetch "atado" a una fuente, para pasarlo a funciones que aceptan su propio fetch. */
export const fetcherFor = (source: Source, opts: Omit<NetOptions, "source"> = {}): typeof fetch =>
  ((input: RequestInfo | URL, init?: RequestInit) => netFetch(String(input), init, { source, ...opts })) as typeof fetch;
