import { describe, expect, it } from "vitest";
import { hitsByWallet, recordHits } from "../src/core/wallets";
import { createList, toggleInList } from "../src/ui/Lists";
import { emptyState, type AppState } from "../src/core/types";
import type { Trade } from "../src/core/trades";

const tr = (id: string, wallet: string, kind: "buy" | "sell", usd: number, at: number): Trade => ({ id, at, kind, wallet, tx: "tx" + id, usd, tokens: 1, quote: 1, priceUsd: 1 });

describe("wallets seguidas", () => {
  it("apunta solo las operaciones nuevas de wallets seguidas", () => {
    let s: AppState = { ...emptyState(), wallets: { KOL: { label: "KOL", addedAt: 0 } } };
    const t = [tr("1", "KOL", "buy", 100, 1), tr("2", "OTRA", "buy", 50, 2), tr("3", "KOL", "sell", 40, 3)];
    s = recordHits(s, "M", t);
    expect(s.walletHits?.M).toHaveLength(2);
    expect(recordHits(s, "M", t)).toBe(s); // sin cambios → mismo estado
    const h = hitsByWallet(s.walletHits!.M);
    expect(h[0]).toMatchObject({ wallet: "KOL", buys: 1, sells: 1, buyUsd: 100, sellUsd: 40 });
  });
  it("sin wallets seguidas no toca nada", () => {
    const s = emptyState();
    expect(recordHits(s, "M", [tr("1", "X", "buy", 1, 1)])).toBe(s);
  });
});

describe("listas", () => {
  it("crea listas y mete y saca monedas", () => {
    const [s1, id] = createList(emptyState(), "Favoritas");
    const s2 = toggleInList(s1, id, "M");
    expect(s2.lists?.[id].mints).toEqual(["M"]);
    expect(toggleInList(s2, id, "M").lists?.[id].mints).toEqual([]);
  });
});
