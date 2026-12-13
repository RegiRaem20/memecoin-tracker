import { describe, expect, it } from "vitest";
import type { MarketData } from "../supabase/functions/_shared/types.ts";
import { estimateFees, feeRate } from "../src/core/fees";
import { firedAlerts, volumeSpike } from "../src/core/alerts";
import { normalize } from "../src/core/compare";
import { calibrate } from "../src/core/calibrate";
import { equity, newAccount, rBuy, rSell } from "../src/core/replay";
import { emptyState, type AppState, type Point } from "../src/core/types";

const mk = (o: Partial<MarketData> = {}): MarketData => ({
  pairAddress: "P", dexId: "pumpswap", allDexIds: ["pumpswap"], priceUsd: 0.0001, priceSol: 0.0000005, marketCapUsd: 110_000,
  liquidityUsd: 12_000, volume24hUsd: 1_000_000, buys24h: 900, sells24h: 700, pairCreatedAt: 0, name: "M", symbol: "M",
  extra: { volumeH1: 8_000, volumeM5: 500, buysH1: 60, sellsH1: 50, socials: [], boosts: null }, ...o,
});

describe("fees frente a MC (R08)", () => {
  it("usa la comisión del DEX y compara con MC ÷ 5.500", () => {
    expect(feeRate(mk()).rate).toBe(0.003);
    const f = estimateFees(mk(), [], 200)!;
    expect(f.feesSol).toBeCloseTo(15, 5); // 1M × 0,3% = 3.000 $ = 15 SOL
    expect(f.expectedSol).toBeCloseTo(20, 5);
    expect(f.verdict).toBe("ok");
    expect(estimateFees(mk({ volume24hUsd: 100_000 }), [], 200)!.verdict).toBe("muy_bajas");
  });
});

describe("avisos", () => {
  it("salta el aviso al cruzar el nivel y solo una vez", () => {
    const a = [{ id: "1", mint: "M", mc: 100_000, dir: "sube" as const, createdAt: 0, firedAt: null }, { id: "2", mint: "M", mc: 90_000, dir: "baja" as const, createdAt: 0, firedAt: null }];
    const r = firedAlerts(a, new Map([["M", mk()]]));
    expect(r.map((x) => x.id)).toEqual(["1"]);
    expect(firedAlerts([{ ...a[0], firedAt: 5 }], new Map([["M", mk()]]))).toHaveLength(0);
  });
  it("detecta un pico de volumen", () => {
    expect(volumeSpike(mk({ extra: { volumeH1: 14_000, volumeM5: 4_000, buysH1: 0, sellsH1: 0, socials: [], boosts: null } }))).toBeGreaterThan(3);
    expect(volumeSpike(mk())).toBeNull();
  });
});

describe("comparar", () => {
  it("normaliza en % desde el mismo momento", () => {
    const c = (at: number, v: number) => ({ at, open: v, high: v, low: v, close: v });
    const [a, b] = normalize([{ candles: [c(0, 1), c(1, 2)], createdAt: null }, { candles: [c(1, 10), c(2, 5)], createdAt: null }], "tiempo");
    expect(a.map((p) => p.pct)).toEqual([0]);
    expect(b.map((p) => p.pct)).toEqual([0, -50]);
  });
});

describe("calibrar", () => {
  it("cuenta qué reglas saltaron en monedas que acabaron mal", () => {
    const t0 = Date.UTC(2026, 11, 1);
    const tok = (mint: string) => ({ mint, symbol: mint, name: mint, protocol: "pumpfun" as const, phase: "migrada" as const, pairAddress: "P", pairCreatedAt: 0, addedAt: new Date(t0).toISOString(), active: true });
    const s: AppState = {
      ...emptyState(),
      tokens: { A: tok("A"), B: tok("B") },
      prints: { A: { at: t0, mc: 100_000, liqPct: 1, volLiq: 1, ageMin: 1, buyRatio: 0.5, h1: 0, phase: "migrada" }, B: { at: t0, mc: 100_000, liqPct: 1, volLiq: 1, ageMin: 1, buyRatio: 0.5, h1: 0, phase: "migrada" } },
      history: { A: [[t0 + 168 * 3600_000, 0, 0, 2_000] as unknown as Point], B: [[t0 + 168 * 3600_000, 0, 0, 300_000] as unknown as Point] },
      checkSnaps: { A: { at: t0, score: 40, verdict: "riesgo_alto", flagged: ["R27|Sigue viva"], late: false }, B: { at: t0, score: 80, verdict: "aceptable", flagged: [], late: false } },
    };
    const c = calibrate(s, t0 + 200 * 3600_000);
    expect(c.coins).toBe(2);
    expect(c.baseBadPct).toBe(50);
    expect(c.rules[0]).toMatchObject({ rule: "R27", n: 1, bad: 1, lift: 2 });
  });
});

describe("repetición", () => {
  it("compra y vende con comisión", () => {
    let a = rBuy(newAccount(1), 1, 0.001, 0);
    a = rSell(a, 1, 0.002, 1);
    expect(equity(a, 0.002)).toBeCloseTo(1 * 0.99 * 2 * 0.99, 6);
  });
});
