import { describe, expect, it } from "vitest";
import { daysFromCandles, daysFromHistory, mergeDays } from "../src/core/daily";
import { ema, macd, rsi, summarize } from "../src/core/indicators";
import type { Point } from "../src/core/types";

describe("indicadores", () => {
  it("EMA arranca con la media simple", () => {
    expect(ema([1, 2, 3, 4], 3)).toEqual([null, null, 2, 3]);
  });
  it("RSI es 100 si solo sube y bajo si solo baja", () => {
    const up = Array.from({ length: 30 }, (_, i) => i + 1);
    expect(rsi(up).at(-1)).toBe(100);
    expect(rsi([...up].reverse()).at(-1)).toBeLessThan(1);
  });
  it("MACD positivo en tendencia alcista y resumen alcista", () => {
    const up = Array.from({ length: 60 }, (_, i) => 100 * 1.02 ** i);
    expect(macd(up).line.at(-1)!).toBeGreaterThan(0);
    const t = summarize(up.map((c) => ({ o: c / 1.02, h: c * 1.01, l: c / 1.03, c, v: 10 })))!;
    expect(t.bias).toBe("alcista");
    expect(t.fromHighPct).toBeLessThanOrEqual(0);
  });
});

describe("registro diario", () => {
  it("convierte velas diarias y prefiere velas a mediciones locales", () => {
    const day = new Date(2026, 11, 9, 0, 0).getTime();
    const v = daysFromCandles([{ at: day, o: 1, h: 3, l: 1, c: 2, v: 500 }], 1_000_000);
    expect(v[0]).toMatchObject({ day: "2026-12-09", avgUsd: 2, avgMc: 2_000_000, source: "velas" });
    const pts: Point[] = [[day + 3600_000, 1, null, 1_000_000, null, null, 0], [day + 7200_000, 3, null, 3_000_000, null, null, 0]];
    const loc = daysFromHistory(pts);
    expect(loc[0]).toMatchObject({ day: "2026-12-09", avgUsd: 2, avgMc: 2_000_000, source: "local" });
    expect(mergeDays(v, loc)[0].source).toBe("velas");
    expect(mergeDays(loc, v)[0].source).toBe("velas");
  });
});
