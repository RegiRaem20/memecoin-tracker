import { describe, expect, it } from "vitest";
import { flowSummary, multiWallet, parseTrades, whaleThreshold, type Trade } from "../src/core/trades";
import { positionSol, suggestEntry } from "../src/core/entry";
import type { Bar } from "../src/core/indicators";

const raw = (i: number, kind: "buy" | "sell", wallet: string, usd: number, tokens: number, ts: string) => ({
  id: `t${i}`, attributes: {
    tx_hash: `h${i}`, tx_from_address: wallet, kind, volume_in_usd: String(usd), block_timestamp: ts,
    from_token_amount: kind === "buy" ? "1" : String(tokens), to_token_amount: kind === "buy" ? String(tokens) : "1",
    price_from_in_usd: kind === "buy" ? "200" : "0.0001", price_to_in_usd: kind === "buy" ? "0.0001" : "200",
  },
});

describe("feed de operaciones", () => {
  it("lee compras y ventas de GeckoTerminal con el lado correcto", () => {
    const t = parseTrades({ data: [raw(1, "buy", "A", 200, 2e6, "2026-12-13T08:00:00Z"), raw(2, "sell", "B", 50, 5e5, "2026-12-13T08:01:00Z")] });
    expect(t[0].kind).toBe("sell"); // más reciente primero
    expect(t[1]).toMatchObject({ kind: "buy", wallet: "A", tokens: 2e6, quote: 1, priceUsd: 0.0001, usd: 200 });
  });
  it("detecta varias wallets comprando lo mismo en el mismo segundo", () => {
    const at = "2026-12-13T08:00:00Z";
    const t = parseTrades({ data: [raw(1, "buy", "A", 100, 1_000_000, at), raw(2, "buy", "B", 102, 1_030_000, at), raw(3, "buy", "C", 98, 990_000, at), raw(4, "buy", "D", 400, 4e6, "2026-12-13T08:05:00Z")] });
    const cl = multiWallet(t);
    expect(cl).toHaveLength(1);
    expect(cl[0].wallets.sort()).toEqual(["A", "B", "C"]);
    expect(flowSummary(t).clusters).toBe(1);
  });
  it("no confunde importes distintos con multi-wallet", () => {
    const at = "2026-12-13T08:00:00Z";
    const t = parseTrades({ data: [raw(1, "buy", "A", 100, 1e6, at), raw(2, "buy", "B", 300, 3e6, at)] });
    expect(multiWallet(t)).toHaveLength(0);
  });
  it("el umbral de ballena es al menos 500 $", () => {
    const t = Array.from({ length: 50 }, (_, i) => ({ usd: i * 10 } as Trade));
    expect(whaleThreshold(t)).toBe(500);
  });
});

describe("entrada sugerida", () => {
  const up: Bar[] = Array.from({ length: 80 }, (_, i) => { const c = 100_000 + i * 1000 + (i % 5) * 800; return { o: c - 500, h: c + 1500, l: c - 1500, c }; });
  it("en tendencia alcista propone zona bajo el precio, stop debajo y objetivo encima", () => {
    const p = suggestEntry(up, up.at(-1)!.c, null, null);
    expect(p.zoneLow!).toBeLessThan(p.zoneHigh!);
    expect(p.stop!).toBeLessThan(p.zoneLow!);
    expect(p.target1!).toBeGreaterThan(p.zoneHigh!);
    expect(p.rr!).toBeGreaterThan(1);
  });
  it("con veto no entra", () => {
    const p = suggestEntry(up, 150_000, { score: 0, verdict: "descartar", items: [{ rule: "R02", title: "Mint", status: "falla", detail: "x", points: 100, veto: true }], measured: 1, total: 1, candlesUsed: false }, null);
    expect(p.stance).toBe("no_entrar");
  });
  it("el tamaño arriesga el % pedido", () => {
    const sol = positionSol(10, 2, 100_000, 80_000); // 20% + 2% de pérdida
    expect(sol * 0.22).toBeCloseTo(0.2, 2);
  });
});
