import { describe, expect, it } from "vitest";
import type { MarketData } from "../supabase/functions/_shared/types.ts";
import { checkToken } from "../src/core/check";
import { classify, deathMeter, findSimilar, outcome, similarity } from "../src/core/library";
import { parsePool } from "../src/core/pool";
import { buildReport } from "../src/core/report";
import type { AppState, Fingerprint, Point, Token } from "../src/core/types";

const token = (o: Partial<Token> = {}): Token => ({
  mint: "M", symbol: "M", name: "M", protocol: "pumpfun", phase: "migrada", pairAddress: "P", pairCreatedAt: 0,
  addedAt: "2026-12-08T00:00:00Z", active: true, ...o,
});
const mk = (o: Partial<MarketData> = {}): MarketData => ({
  pairAddress: "P", dexId: "pumpswap", allDexIds: ["pumpswap"], priceUsd: 0.0001, priceSol: 0.0000005, marketCapUsd: 40_000,
  liquidityUsd: 12_000, volume24hUsd: 150_000, buys24h: 900, sells24h: 700, pairCreatedAt: 0, name: "M", symbol: "M",
  change: { m5: 1, h1: 5, h6: 10, h24: 20 },
  extra: { volumeH1: 8_000, volumeM5: 500, buysH1: 60, sellsH1: 50, socials: ["twitter"], boosts: null },
  ...o,
});
const fp = (o: Partial<Fingerprint> = {}): Fingerprint => ({ at: 0, mc: 40_000, liqPct: 30, volLiq: 10, ageMin: 120, buyRatio: 0.55, h1: 5, phase: "migrada", ...o });

describe("desenlaces", () => {
  it("clasifica por cambio de MC", () => {
    expect(classify(-95)).toBe("rug");
    expect(classify(-75)).toBe("muerta");
    expect(classify(150)).toBe("runner");
    expect(classify(30)).toBe("sube");
    expect(classify(-30)).toBe("baja");
    expect(classify(5)).toBe("lateral");
  });
  it("calcula el desenlace a 24 h con el historial", () => {
    const start = Date.UTC(2026, 11, 8);
    const pts: Point[] = [[start + 24 * 3600_000, 0, 0, 120_000] as unknown as Point];
    const s = { tokens: { M: token() }, prints: { M: fp({ at: start, mc: 40_000 }) }, history: { M: pts }, daily: {} } as unknown as AppState;
    expect(outcome(s, "M", 24, start + 30 * 3600_000).result).toBe("runner");
    expect(outcome(s, "M", 24, start + 3600_000).result).toBe("pendiente");
  });
});

describe("medidor de muerte", () => {
  it("una moneda sana está viva", () => {
    expect(deathMeter(mk(), [], []).level).toBe("viva");
  });
  it("sin volumen, sin liquidez y lejos del máximo está muerta", () => {
    const pts = [[0, 0, 0, 500_000]] as unknown as Point[];
    const d = deathMeter(mk({ marketCapUsd: 5_000, liquidityUsd: 800, extra: { volumeH1: 5, volumeM5: 0, buysH1: 1, sellsH1: 1, socials: [], boosts: null } }), pts, []);
    expect(d.level).toBe("muerta");
    expect(d.reasons.length).toBeGreaterThan(2);
  });
});

describe("parecidos", () => {
  it("huellas iguales se parecen mucho y distintas poco", () => {
    expect(similarity(fp(), fp())).toBe(100);
    expect(similarity(fp(), fp({ mc: 4_000_000, liqPct: 2, volLiq: 0.1, buyRatio: 0.2, h1: -60 }))!).toBeLessThan(40);
    expect(similarity(fp(), fp({ phase: "nueva" }))).toBe(85);
  });
  it("avisa de monedas del cementerio parecidas", () => {
    const s = { tokens: {}, prints: {}, history: {}, daily: {} } as unknown as AppState;
    const graves = { D: { mint: "D", symbol: "DEAD", name: null, imageUrl: null, diedAt: 0, reasons: [], print: fp({ mc: 42_000 }), peakMc: 100_000, lastMc: 3_000, addedAt: "" } };
    const r = findSimilar(s, "M", fp(), graves);
    expect(r[0].dead).toBe(true);
    expect(r[0].score).toBeGreaterThan(70);
  });
});

describe("datos del par y on-chain", () => {
  it("lee compradores y vendedores de GeckoTerminal", () => {
    const p = parsePool({ data: { attributes: { transactions: { h1: { buys: 10, sells: 4, buyers: 8, sellers: 3 } }, volume_usd: { h1: "1234.5" }, reserve_in_usd: "9000" } } });
    expect(p.tx.h1).toEqual({ buys: 10, sells: 4, buyers: 8, sellers: 3 });
    expect(p.volume.h1).toBe(1234.5);
    expect(p.reserveUsd).toBe(9000);
  });
  it("con mint authority activa veta y con datos on-chain el tope sube", () => {
    const oc = { at: 0, mintAuthority: "X", freezeAuthority: null, isToken2022: false, supply: 1e9, top10Pct: 20, top1Pct: 3, holders: [] };
    const bad = checkToken(token(), mk(), null, Date.now(), oc);
    expect(bad.verdict).toBe("descartar");
    const good = checkToken(token(), mk(), null, Date.now(), { ...oc, mintAuthority: null });
    expect(good.verdict).not.toBe("descartar");
    expect(good.score).toBeGreaterThan(80);
  });
  it("el informe para Claude incluye el contrato y la pregunta", () => {
    const s = { tokens: { M: token() }, prints: {}, history: {}, daily: {}, paper: { positions: {}, orders: [], trades: [], fills: [], sol: 10, startingSol: 10 } } as unknown as AppState;
    const md = buildReport(s, "M", mk(), { check: null, onchain: null, pool: null, bars: [], tf: null, similar: [] });
    expect(md).toContain("Contrato: M");
    expect(md).toContain("M");
    expect(md.length).toBeGreaterThan(100);
  });
});
