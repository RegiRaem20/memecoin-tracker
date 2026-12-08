import { describe, expect, it } from "vitest";
import { groupByBaseToken, parsePairs } from "../supabase/functions/_shared/dexscreener.ts";
import {
  FIXED_FEE_SOL, mcToPriceSol, metrics, portfolio, simulateBuy, simulateSell, triggerFill, type Fill,
} from "../supabase/functions/_shared/paper.ts";
import { budgetFactor, isDue, looksDead, snapshotIntervalMin } from "../supabase/functions/_shared/schedule.ts";

const H = 3600_000;

describe("calendario de fotos", () => {
  it("cada 5 min al principio, luego 30 y 60, y para a los 7 días", () => {
    expect(snapshotIntervalMin(1 * H, false)).toBe(5);
    expect(snapshotIntervalMin(10 * H, false)).toBe(30);
    expect(snapshotIntervalMin(3 * 24 * H, false)).toBe(60);
    expect(snapshotIntervalMin(8 * 24 * H, false)).toBeNull();
    expect(snapshotIntervalMin(8 * 24 * H, true)).toBe(60);
  });
  it("decide si toca foto", () => {
    const now = new Date("2026-12-10T12:00:00Z");
    const addedAt = "2026-12-10T10:00:00Z";
    expect(isDue({ addedAt, lastSnapshotAt: null, hasOpenPaper: false }, now, 1)).toBe(true);
    expect(isDue({ addedAt, lastSnapshotAt: "2026-12-10T11:56:00Z", hasOpenPaper: false }, now, 1)).toBe(false);
    expect(isDue({ addedAt, lastSnapshotAt: "2026-12-10T11:55:05Z", hasOpenPaper: false }, now, 1)).toBe(true);
    expect(isDue({ addedAt, lastSnapshotAt: "2026-12-10T11:55:05Z", hasOpenPaper: false }, now, 2)).toBe(false);
    expect(isDue({ addedAt, lastSnapshotAt: null, hasOpenPaper: false }, now, Infinity)).toBe(false);
  });
  it("frena si el gasto va por encima del cupo", () => {
    const mid = new Date("2026-12-16T00:00:00Z"); // ~mitad de mes
    expect(budgetFactor(300_000, mid)).toBe(1);
    expect(budgetFactor(700_000, mid)).toBe(2);
    expect(budgetFactor(980_000, mid)).toBe(Infinity);
  });
  it("detecta monedas muertas", () => {
    expect(looksDead(500, 200)).toBe(true);
    expect(looksDead(5000, 200)).toBe(false);
    expect(looksDead(null, 200)).toBe(false);
  });
});

describe("DexScreener por lotes", () => {
  it("agrupa pares por moneda y lee el precio en SOL", () => {
    const g = groupByBaseToken([
      { baseToken: { address: "A" }, quoteToken: { symbol: "SOL" }, priceNative: "0.0000002", dexId: "pumpswap", liquidity: { usd: 1 } },
      { baseToken: { address: "B" }, quoteToken: { symbol: "USDC" }, priceNative: "0.5", dexId: "raydium" },
    ]);
    expect([...g.keys()]).toEqual(["A", "B"]);
    expect(parsePairs(g.get("A")!)!.priceSol).toBeCloseTo(0.0000002);
    expect(parsePairs(g.get("B")!)!.priceSol).toBeNull();
  });
});

describe("simulación de operaciones", () => {
  const pool = { priceSol: 0.000001, priceUsd: 0.0002, liquidityUsd: 20_000 }; // SOL = 200 $, 50 SOL por lado
  it("una compra paga comisiones e impacto", () => {
    const e = simulateBuy(1, pool)!;
    expect(e.tokens).toBeLessThan(1 / 0.000001);
    expect(e.feeSol).toBeCloseTo(0.01 + FIXED_FEE_SOL);
    expect(e.impactPct).toBeGreaterThan(1); // 1 SOL sobre 50 SOL de pool ≈ 2%
    expect(e.impactPct).toBeLessThan(3);
  });
  it("comprar y vender al mismo precio pierde dinero (comisiones + impacto)", () => {
    const b = simulateBuy(1, pool)!;
    const s = simulateSell(b.tokens, pool)!;
    expect(s.sol).toBeLessThan(1);
    expect(s.sol).toBeGreaterThan(0.9);
  });
  it("sin liquidez conocida aplica un 2% fijo", () => {
    const e = simulateBuy(1, { priceSol: 0.000001, priceUsd: null, liquidityUsd: null })!;
    expect(e.impactPct).toBeCloseTo(2);
  });
  it("un importe menor que las comisiones no se ejecuta", () => {
    expect(simulateBuy(0.0003, pool)).toBeNull();
  });
});

describe("órdenes pendientes", () => {
  it("la compra límite exige atravesar el precio un 1%", () => {
    const o = { side: "compra" as const, kind: "limite" as const, triggerPriceSol: 100 };
    expect(triggerFill(o, 99.5)).toBeNull();
    expect(triggerFill(o, 98.9)).toBe(100);
  });
  it("venta límite y stop", () => {
    expect(triggerFill({ side: "venta", kind: "limite", triggerPriceSol: 100 }, 101.5)).toBe(100);
    expect(triggerFill({ side: "venta", kind: "limite", triggerPriceSol: 100 }, 100.5)).toBeNull();
    expect(triggerFill({ side: "venta", kind: "stop", triggerPriceSol: 100 }, 80)).toBe(80);
    expect(triggerFill({ side: "venta", kind: "stop", triggerPriceSol: 100 }, 101)).toBeNull();
  });
  it("convierte market cap en precio", () => {
    expect(mcToPriceSol(40_000, 50_000, 0.00001)).toBeCloseTo(0.000008);
    expect(mcToPriceSol(0, 50_000, 0.00001)).toBeNull();
  });
});

describe("cartera y métricas", () => {
  const fills: Fill[] = [
    { mint: "A", side: "compra", tokens: 1000, sol: 0.2, at: "2026-12-10T10:00:00Z", verdict: "pasa_vetos" },
    { mint: "A", side: "venta", tokens: 500, sol: 0.25, at: "2026-12-10T11:00:00Z" },
    { mint: "A", side: "venta", tokens: 500, sol: 0.15, at: "2026-12-10T12:00:00Z" },
    { mint: "B", side: "compra", tokens: 100, sol: 0.3, at: "2026-12-10T13:00:00Z", verdict: "desaprueba" },
    { mint: "B", side: "venta", tokens: 100, sol: 0.1, at: "2026-12-10T14:00:00Z" },
    { mint: "C", side: "compra", tokens: 50, sol: 0.1, at: "2026-12-10T15:00:00Z" },
  ];
  it("calcula caja, posiciones y operaciones cerradas", () => {
    const p = portfolio(fills, 2);
    expect(p.cash).toBeCloseTo(2 - 0.2 + 0.25 + 0.15 - 0.3 + 0.1 - 0.1);
    expect(p.positions).toEqual([{ mint: "C", tokens: 50, costSol: 0.1, boughtSol: 0.1, soldSol: 0 }]);
    expect(p.trades.map((t) => [t.mint, Number(t.pnlSol.toFixed(3))])).toEqual([["A", 0.2], ["B", -0.2]]);
    expect(p.trades[0].multiple).toBeCloseTo(2);
    expect(p.trades[0].sizePctOfEquity).toBeCloseTo(10);
  });
  it("calcula métricas y separa por veredicto", () => {
    const { trades } = portfolio(fills, 2);
    const m = metrics(trades, 2);
    expect(m.closedTrades).toBe(2);
    expect(m.winRatePct).toBe(50);
    expect(m.realizedSol).toBeCloseTo(0);
    expect(m.avgMultipleWinners).toBeCloseTo(2);
    expect(m.avgMultipleLosers).toBeCloseTo(1 / 3);
    expect(m.maxDrawdownPct).toBeCloseTo((0.2 / 2.2) * 100);
    expect(m.byVerdict.pasa_vetos.pnlSol).toBeCloseTo(0.2);
    expect(m.byVerdict.desaprueba.pnlSol).toBeCloseTo(-0.2);
  });
});
