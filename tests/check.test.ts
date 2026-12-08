import { describe, expect, it } from "vitest";
import type { MarketData } from "../supabase/functions/_shared/types.ts";
import { checkToken } from "../src/core/check";
import type { Token } from "../src/core/types";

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

describe("chequeo de fiabilidad", () => {
  it("una moneda sana sale aceptable y marca lo no medible", () => {
    const r = checkToken(token(), mk(), null);
    expect(r.verdict).toBe("aceptable");
    expect(r.items.find((i) => i.rule === "R02")?.status).toBe("sin_dato");
    expect(r.items.find((i) => i.rule === "R39")?.status).toBe("bonus");
  });
  it("veta un posible honeypot y un protocolo ajeno", () => {
    expect(checkToken(token(), mk({ sells24h: 0, buys24h: 300 }), null).verdict).toBe("descartar");
    expect(checkToken(token({ protocol: "otro" }), mk(), null).score).toBe(0);
  });
  it("penaliza liquidez fina, volumen muerto y saltos verticales", () => {
    const candles = [0, 1, 2, 3, 4].map((i) => ({ at: Date.now() - i * 300_000, open: 1, high: i === 2 ? 2 : 1.05, low: 0.95, close: 1 }));
    const r = checkToken(token(), mk({ liquidityUsd: 1_500, extra: { volumeH1: 50, volumeM5: 0, buysH1: 2, sellsH1: 3, socials: [], boosts: null } }), candles);
    expect(r.items.find((i) => i.rule === "R16")?.status).toBe("falla");
    expect(r.items.find((i) => i.rule === "R27")?.status).toBe("falla");
    expect(r.items.find((i) => i.rule === "R28")?.status).toBe("falla");
    expect(r.verdict).toBe("riesgo_alto");
  });
});
