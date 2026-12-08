import { describe, expect, it } from "vitest";
import type { MarketData } from "../supabase/functions/_shared/types.ts";
import { buy, cancel, heldTokens, openOrders, PaperError, paperPortfolio, processOrders, reset, sell } from "../src/core/engine";
import { parseOhlcv, timeframeFor } from "../src/core/gecko";
import { addLivePoint, compact, mergeRecovered, pointAt } from "../src/core/history";
import { emptyState, type AppState, type Point } from "../src/core/types";

const NOW = new Date("2026-12-10T12:00:00Z");
const MINT = "GatoMint1111111111111111111111111111111pump";
const market = (priceSol: number, mc = 50_000): MarketData => ({
  pairAddress: "POOL", dexId: "pumpswap", allDexIds: ["pumpswap"], priceUsd: priceSol * 200, priceSol,
  marketCapUsd: mc, liquidityUsd: 20_000, volume24hUsd: 30_000, buys24h: 100, sells24h: 80, pairCreatedAt: 0, name: "Gato", symbol: "GATO",
});

function withToken(): AppState {
  const s = emptyState(NOW);
  s.tokens[MINT] = { mint: MINT, symbol: "GATO", name: "Gato", protocol: "pumpfun", phase: "migrada", pairAddress: "POOL", pairCreatedAt: 0, addedAt: NOW.toISOString(), active: true };
  return s;
}

describe("práctica en el navegador", () => {
  it("compra y vende a mercado", () => {
    let s = buy(withToken(), MINT, 0.5, "mercado", null, market(0.00001), NOW);
    expect(heldTokens(s, MINT)).toBeGreaterThan(0);
    expect(paperPortfolio(s).cash).toBeCloseTo(1.5);
    s = sell(s, MINT, 1, "mercado", null, market(0.00002, 100_000), NOW);
    const p = paperPortfolio(s);
    expect(p.positions).toHaveLength(0);
    expect(p.trades[0].multiple).toBeGreaterThan(1.8);
    expect(p.trades[0].multiple).toBeLessThan(2);
  });

  it("no deja gastar más de lo disponible, contando órdenes pendientes", () => {
    const s = buy(withToken(), MINT, 1.5, "limite", 40_000, market(0.00001), NOW);
    expect(paperPortfolio(s).available).toBeCloseTo(0.5);
    expect(() => buy(s, MINT, 1, "mercado", null, market(0.00001), NOW)).toThrow(PaperError);
  });

  it("rechaza órdenes sin sentido", () => {
    expect(() => buy(withToken(), MINT, 0.5, "limite", 60_000, market(0.00001), NOW)).toThrow(/por encima/);
    expect(() => sell(withToken(), MINT, 1, "mercado", null, market(0.00001), NOW)).toThrow(/posición/);
    expect(() => buy(withToken(), MINT, 0.5, "mercado", null, { ...market(0.00001), priceSol: null }, NOW)).toThrow(/precio en SOL/);
  });

  it("ejecuta una compra límite con velas recuperadas", () => {
    let s = buy(withToken(), MINT, 0.5, "limite", 40_000, market(0.00001), NOW); // límite = 0.000008
    const later = NOW.getTime() + 10 * 60_000;
    const [s2, n0] = processOrders(s, MINT, [{ at: later, open: 0.0000095, high: 0.0000096, low: 0.0000081, close: 0.000009 }], market(0.000009), true);
    expect(n0).toBe(0); // rozó pero no atravesó un 1%
    s = s2;
    const [s3, n1] = processOrders(s, MINT, [{ at: later + 60_000, open: 0.0000085, high: 0.0000085, low: 0.0000078, close: 0.000008 }], market(0.000008, 40_000), true);
    expect(n1).toBe(1);
    expect(openOrders(s3)).toHaveLength(0);
    expect(s3.paper.fills[0].recovered).toBe(true);
    expect(s3.paper.fills[0].mcUsd).toBeCloseTo(40_000);
  });

  it("ignora velas anteriores a la orden y ejecuta el stop con hueco a la baja", () => {
    let s = buy(withToken(), MINT, 0.5, "mercado", null, market(0.00001), NOW);
    s = sell(s, MINT, 1, "stop", 35_000, market(0.00001), NOW); // stop = 0.000007
    const before = NOW.getTime() - 10 * 60_000;
    expect(processOrders(s, MINT, [{ at: before, open: 0.000006, high: 0.000006, low: 0.000005, close: 0.000005 }], market(0.00001), true)[1]).toBe(0);
    const [s2, n] = processOrders(s, MINT, [{ at: NOW.getTime() + 60_000, open: 0.000005, high: 0.000005, low: 0.000004, close: 0.000004 }], market(0.000004, 20_000), true);
    expect(n).toBe(1);
    const sale = s2.paper.fills.at(-1)!;
    expect(sale.mcUsd).toBeCloseTo(25_000); // se vendió a la apertura (0.000005), peor que el stop
  });

  it("cancelar y reiniciar", () => {
    let s = buy(withToken(), MINT, 0.5, "limite", 40_000, market(0.00001), NOW);
    s = cancel(s, s.paper.orders[0].id, NOW);
    expect(openOrders(s)).toHaveLength(0);
    s = buy(s, MINT, 0.5, "mercado", null, market(0.00001), NOW);
    s = reset(s, 5, NOW);
    expect(paperPortfolio(s).cash).toBe(5);
    expect(s.paper.fills).toHaveLength(1); // el historial anterior se conserva
  });
});

describe("historial", () => {
  const p = (minAgo: number, price = 1): Point => [NOW.getTime() - minAgo * 60_000, price, price, 1, 1, 1, 0];
  it("guarda como mucho un punto en vivo cada 5 minutos", () => {
    let h: Point[] = [p(10)];
    h = addLivePoint(h, p(8));
    h = addLivePoint(h, p(5));
    expect(h).toHaveLength(2);
  });
  it("reduce lo antiguo y borra lo de más de 30 días", () => {
    const pts = Array.from({ length: 2 * 24 * 60 }, (_, i) => p(i)).reverse();
    const c = compact([p(31 * 24 * 60), ...pts], NOW.getTime());
    expect(c.length).toBeLessThan(400);
    expect(c[0][0]).toBeGreaterThan(NOW.getTime() - 31 * 24 * 3600_000);
  });
  it("mezcla puntos recuperados y busca el más cercano", () => {
    const h = mergeRecovered([p(60), p(0)], [p(30, 2), p(60)]);
    expect(h).toHaveLength(3);
    expect(pointAt(h, NOW.getTime() - 20 * 60_000)![1]).toBe(2);
  });
});

describe("velas", () => {
  it("elige el tamaño de vela según el hueco", () => {
    expect(timeframeFor(60 * 60_000).aggregate).toBe(1);
    expect(timeframeFor(2 * 24 * 3600_000).aggregate).toBe(5);
    expect(timeframeFor(30 * 24 * 3600_000).timeframe).toBe("hour");
  });
  it("lee la respuesta de GeckoTerminal", () => {
    const c = parseOhlcv({ data: { attributes: { ohlcv_list: [[1700000060, 2, 3, 1, 2.5, 10], [1700000000, 1, 2, 0.5, 1.5, 5], [1700000120, 0, 0, 0, 0, 0]] } } });
    expect(c.map((x) => x.at)).toEqual([1700000000000, 1700000060000]);
    expect(c[1].high).toBe(3);
  });
});

describe("modificar órdenes y entrada", () => {
  it("cambia el MC y el % de una venta, y valida igual que al crearla", async () => {
    const { modify, openOrders: oo } = await import("../src/core/engine");
    let s = buy(withToken(), MINT, 0.5, "mercado", null, market(0.00001), NOW);
    s = sell(s, MINT, 0.5, "limite", 100_000, market(0.00001), NOW);
    const id = oo(s)[0].id;
    s = modify(s, id, { triggerMcUsd: 150_000, tokenFraction: 1 }, market(0.00001), NOW);
    expect(oo(s)).toHaveLength(1);
    expect(oo(s)[0]).toMatchObject({ id, triggerMcUsd: 150_000, tokenFraction: 1, kind: "limite" });
    s = modify(s, id, { triggerMcUsd: 30_000, kind: "stop" }, market(0.00001), NOW);
    expect(oo(s)[0].kind).toBe("stop");
    expect(() => modify(s, id, { triggerMcUsd: 80_000, kind: "stop" }, market(0.00001), NOW)).toThrow(/por debajo/);
  });
  it("dice cuándo y a qué MC entraste", async () => {
    const { entryInfo } = await import("../src/core/live");
    const { currentFills } = await import("../src/core/engine");
    let s = buy(withToken(), MINT, 0.5, "mercado", null, market(0.00001, 50_000), NOW);
    s = buy(s, MINT, 1.5, "mercado", null, market(0.00002, 100_000), new Date(NOW.getTime() + 60_000));
    const e = entryInfo(currentFills(s), MINT)!;
    expect(e.buys).toBe(2);
    expect(e.firstAt).toBe(NOW.toISOString());
    expect(e.avgMc).toBeCloseTo((50_000 * 0.5 + 100_000 * 1.5) / 2);
    s = sell(s, MINT, 1, "mercado", null, market(0.00002, 100_000), new Date(NOW.getTime() + 120_000));
    expect(entryInfo(currentFills(s), MINT)).toBeNull();
  });
});
