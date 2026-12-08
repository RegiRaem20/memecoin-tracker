import { describe, expect, it } from "vitest";
import { applyLive } from "../src/core/gecko";
import { lastKnown } from "../src/core/history";
import { livePnl, quote } from "../src/core/live";
import { emptyState, type Point } from "../src/core/types";

describe("velas en vivo", () => {
  const c = [{ at: 0, open: 1, high: 1.2, low: 0.9, close: 1.1 }];
  it("actualiza la vela en curso", () => {
    const r = applyLive(c, 30_000, 1.5, 60_000);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ high: 1.5, close: 1.5, low: 0.9 });
  });
  it("abre una vela nueva cuando toca", () => {
    const r = applyLive(c, 61_000, 0.8, 60_000);
    expect(r).toHaveLength(2);
    expect(r[1]).toMatchObject({ at: 60_000, open: 1.1, high: 1.1, low: 0.8, close: 0.8 });
  });
});

describe("posición en directo", () => {
  it("usa el último dato conocido cuando los puntos recuperados no traen liquidez", () => {
    const pts: Point[] = [[1, 1, 0.001, 100_000, 20_000, 5_000, 0], [2, 1.2, 0.0012, 120_000, null, null, 1]];
    expect(lastKnown(pts, 4)).toBe(20_000);
    expect(lastKnown(pts, 3)).toBe(120_000);
  });
  it("calcula ganancia, múltiplo y MC de entrada", () => {
    const s = emptyState();
    s.history.M = [[1, 0.0004, 0.000002, 400_000, 50_000, 0, 0]];
    const q = quote(s, "M", undefined);
    const pnl = livePnl({ mint: "M", tokens: 100_000, costSol: 0.1, boughtSol: 0.1, soldSol: 0 }, q)!;
    expect(pnl.valueSol).toBeCloseTo(0.2);
    expect(pnl.pnlPct).toBeCloseTo(100);
    expect(pnl.multiple).toBeCloseTo(2);
    expect(pnl.entryMc).toBeCloseTo(200_000);
    expect(pnl.pnlUsd).toBeCloseTo(0.1 * 200);
    expect(pnl.exitSol!).toBeLessThan(0.2);
  });
});
