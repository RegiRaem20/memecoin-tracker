import { describe, expect, it } from "vitest";
import type { MarketData } from "../supabase/functions/_shared/types.ts";
import { athOf } from "../src/core/ath";
import { detectNarratives, narrativeStats } from "../src/core/narratives";
import { buildTaPrompt } from "../src/core/claudeTa";
import { parseTrending } from "../src/ui/MarketNarratives";
import { emptyState, type AppState, type Point } from "../src/core/types";

const mk = (mc: number, h24 = 0): MarketData => ({
  pairAddress: "P", dexId: "pumpswap", allDexIds: ["pumpswap"], priceUsd: mc / 1e9, priceSol: mc / 2e11, marketCapUsd: mc,
  liquidityUsd: 1, volume24hUsd: 1, buys24h: 1, sells24h: 1, pairCreatedAt: 0, name: "M", symbol: "M", change: { m5: 0, h1: 0, h6: 0, h24 },
});
const tok = (mint: string, name: string) => ({ mint, symbol: name, name, protocol: "pumpfun" as const, phase: "migrada" as const, pairAddress: "P", pairCreatedAt: 0, addedAt: "2026-12-01T00:00:00Z", active: true });

describe("ATH", () => {
  it("toma el máximo entre mediciones, velas diarias y precio actual", () => {
    const s: AppState = { ...emptyState(), tokens: { M: tok("M", "M") }, history: { M: [[1, 0.0001, 0, 100_000] as unknown as Point] },
      daily: { M: [{ day: "2026-12-02", avgUsd: 0, open: 0, high: 0.0005, low: 0, close: 0, avgMc: null, volume: null, source: "velas" }] } };
    const a = athOf(s, "M", mk(250_000))!;
    expect(a.mc).toBeCloseTo(500_000, 0); // 0,0005 $ × 1.000M de supply
    expect(a.fromPct).toBeCloseTo(-50, 5);
    expect(a.x).toBeCloseTo(2, 5);
  });
});

describe("narrativas", () => {
  it("detecta por nombre y agrupa", () => {
    expect(detectNarratives({ name: "Grok Agent", symbol: "GAGENT" })).toContain("IA y agentes");
    expect(detectNarratives({ name: "dogwifhat", symbol: "WIF" })).toContain("Perros");
    expect(detectNarratives({ name: "Sol Pepe", symbol: "PEPE" })).toContain("Ranas y Pepe");
    const s: AppState = { ...emptyState(), tokens: { A: tok("A", "Doge Inu"), B: tok("B", "Cat Meow") } };
    const st = narrativeStats(s, new Map([["A", mk(1, 50)], ["B", mk(1, -10)]]), [{ mint: "A", pnlSol: 0.5 }]);
    expect(st[0]).toMatchObject({ name: "Perros", avgH24: 50, trades: 1, wins: 1 });
  });
  it("lee los pools en tendencia de GeckoTerminal", () => {
    const r = parseTrending({ data: [{ attributes: { name: "PEPE / SOL", market_cap_usd: "100000", price_change_percentage: { h24: "12" } }, relationships: { base_token: { data: { id: "solana_Mint1" } } } }] });
    expect(r[0]).toMatchObject({ mint: "Mint1", symbol: "PEPE", mc: 100000, h24: 12 });
    expect(r[0].narr).toContain("Ranas y Pepe");
  });
});

describe("prompt de análisis técnico para Claude", () => {
  it("incluye velas, formato de respuesta y análisis anterior", () => {
    const c = Array.from({ length: 40 }, (_, i) => ({ at: Date.UTC(2026, 11, 1, 0, i * 5), open: 1e-6, high: 1.2e-6, low: 0.9e-6, close: 1.1e-6, volume: 100 }));
    const p = buildTaPrompt({ symbol: "M", name: "M", mint: "X", phase: "Migrated", protocol: "Pump.fun", ageH: 5, mcNow: 200_000, liq: 1, vol24: 1, change: undefined,
      tf: [{ label: "5 minutos", candles: c, max: 30 }], mcPerSol: 2e11, days: [], ath: null, check: null, plan: null, trades: [], fees: null, position: null,
      previous: { at: 0, mcAt: 150_000, text: "Veredicto: alcista" } });
    expect(p).toContain("```csv");
    expect(p.split("\n").filter((l) => /^\d\d\/\d\d /.test(l))).toHaveLength(30);
    expect(p).toContain("## Plan de trade");
    expect(p).toContain("Veredicto: alcista");
  });
});
