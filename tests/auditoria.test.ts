import { describe, expect, it } from "vitest";
import { parsePairs } from "../supabase/functions/_shared/dexscreener.ts";
import { backupsToDelete, type BackupMeta } from "../src/core/backup";
import { HttpError, getHealth, netFetch } from "../src/core/net";
import { importState, isWriteBlocked, KEY, loadStateSafe, saveState, unblockWrites, type KV } from "../src/core/storage";
import { emptyState } from "../src/core/types";

function memStore(init: Record<string, string> = {}): KV & { data: Record<string, string> } {
  const data = { ...init };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

describe("protección de datos", () => {
  it("lee un estado válido y lo guarda", () => {
    unblockWrites();
    const s = emptyState();
    const store = memStore({ [KEY]: JSON.stringify(s) });
    const r = loadStateSafe(store);
    expect(r.damaged).toBeNull();
    expect(saveState(r.state, store)).toBeNull();
  });

  it("si lo guardado está dañado, no escribe encima", () => {
    unblockWrites();
    const store = memStore({ [KEY]: "{roto" });
    const r = loadStateSafe(store);
    expect(r.damaged).toBe("{roto");
    expect(isWriteBlocked()).toBe(true);
    expect(saveState(emptyState(), store)).toMatch(/No se está guardando/);
    expect(store.data[KEY]).toBe("{roto");
    unblockWrites();
    expect(saveState(emptyState(), store)).toBeNull();
  });

  it("tampoco escribe encima de una versión que no conoce", () => {
    unblockWrites();
    const store = memStore({ [KEY]: JSON.stringify({ ...emptyState(), version: 2 }) });
    expect(loadStateSafe(store).damaged).not.toBeNull();
    expect(isWriteBlocked()).toBe(true);
    unblockWrites();
  });

  it("rechaza copias incompletas al restaurar", () => {
    expect(() => importState(JSON.stringify({ version: 1, tokens: {}, paper: {} }))).toThrow(/no es una copia/);
    expect(importState(JSON.stringify(emptyState())).version).toBe(1);
  });

  it("conserva las copias recientes, una por día y nunca borra las de rescate", () => {
    const now = Date.UTC(2026, 11, 13, 12);
    const H = 3600_000;
    const list: BackupMeta[] = Array.from({ length: 60 }, (_, i) => ({ at: now - i * H, kb: 1, tokens: 1, reason: "auto" as const }));
    list.push({ at: now - 500 * H, kb: 1, tokens: 0, reason: "rescate" });
    const del = backupsToDelete(list, now);
    const kept = list.filter((b) => !del.includes(b.at));
    expect(kept.filter((b) => b.reason === "auto").length).toBeGreaterThanOrEqual(24);
    expect(kept.some((b) => b.reason === "rescate")).toBe(true);
    const days = (l: BackupMeta[]) => new Set(l.map((b) => new Date(b.at).toISOString().slice(0, 10)));
    expect(days(kept.filter((b) => b.reason === "auto"))).toEqual(days(list.filter((b) => b.reason === "auto"))); // al menos una por día
    expect(del.length).toBeGreaterThan(0);
  });
});

describe("APIs con reintentos", () => {
  const res = (status: number, headers: Record<string, string> = {}) => new Response(status === 200 ? "{}" : "", { status, headers });

  it("reintenta tras un 429 y avisa", async () => {
    const calls: number[] = [];
    const waits: number[] = [];
    const seq = [res(429, { "retry-after": "3" }), res(200)];
    const r = await netFetch("https://x", {}, { source: "gecko", fetchImpl: (async () => { calls.push(1); return seq.shift()!; }) as typeof fetch, sleep: async (ms) => { waits.push(ms); } });
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(waits).toEqual([3000]);
    expect(getHealth().gecko?.ok).toBe(true);
  });

  it("no reintenta un 404 y explica el fallo", async () => {
    let n = 0;
    await expect(netFetch("https://x", {}, { source: "dexscreener", fetchImpl: (async () => { n++; return res(404); }) as typeof fetch, sleep: async () => {} }))
      .rejects.toBeInstanceOf(HttpError);
    expect(n).toBe(1);
    expect(getHealth().dexscreener?.ok).toBe(false);
  });

  it("se rinde tras los reintentos si la red está caída", async () => {
    let n = 0;
    await expect(netFetch("https://x", {}, { source: "rpc", retries: 2, fetchImpl: (async () => { n++; throw new TypeError("Failed to fetch"); }) as typeof fetch, sleep: async () => {} }))
      .rejects.toThrow(/no responde/);
    expect(n).toBe(3);
  });
});

describe("par principal", () => {
  const pair = (quote: string, liq: number, price: string) => ({
    dexId: "raydium", pairAddress: `P-${quote}`, baseToken: { address: "M", symbol: "X" }, quoteToken: { symbol: quote },
    priceNative: price, priceUsd: "1", liquidity: { usd: liq }, marketCap: 1000,
  });
  it("prefiere el par contra SOL aunque otro tenga más liquidez", () => {
    const m = parsePairs([pair("USDC", 90_000, "1"), pair("SOL", 20_000, "0.005")])!;
    expect(m.pairAddress).toBe("P-SOL");
    expect(m.priceSol).toBeCloseTo(0.005);
  });
  it("si no hay par contra SOL usa el de más liquidez", () => {
    const m = parsePairs([pair("USDC", 90_000, "1"), pair("USDT", 10_000, "1")])!;
    expect(m.pairAddress).toBe("P-USDC");
    expect(m.priceSol).toBeNull();
  });
});
