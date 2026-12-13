// Calibrar el chequeo: qué reglas saltaron en las monedas que acabaron mal frente a las que acabaron bien.
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { checkToken } from "./check";
import { outcome, type Outcome } from "./library";
import type { AppState, CheckSnap, Token } from "./types";

export function snapCheck(t: Token, m: MarketData, now: number): CheckSnap {
  const r = checkToken(t, m, null, now);
  return {
    at: now, score: r.score, verdict: r.verdict,
    flagged: r.items.filter((i) => i.status === "falla" || i.status === "aviso").map((i) => `${i.rule}|${i.title}`),
    late: now - new Date(t.addedAt).getTime() > 2 * 3600_000,
  };
}

const BAD: Outcome[] = ["rug", "muerta", "baja"];
const GOOD: Outcome[] = ["runner", "sube"];

export interface RuleStat { key: string; rule: string; title: string; n: number; bad: number; good: number; badPct: number; lift: number | null }
export interface Calibration {
  coins: number;        // monedas con chequeo al añadirlas y desenlace conocido
  baseBadPct: number | null;
  rules: RuleStat[];
  byVerdict: { verdict: string; n: number; bad: number; good: number }[];
  horizon: "7d" | "24h";
}

/** Usa el desenlace a 7 días si lo hay; si no, a 24 h. */
export function calibrate(s: AppState, now = Date.now()): Calibration {
  const rows: { snap: CheckSnap; result: Outcome }[] = [];
  let used7 = 0;
  for (const [mint, snap] of Object.entries(s.checkSnaps ?? {})) {
    if (snap.late) continue;
    let o = outcome(s, mint, 168, now);
    if (o.result === "pendiente") o = outcome(s, mint, 24, now); else used7++;
    if (o.result === "pendiente") continue;
    rows.push({ snap, result: s.graves?.[mint] ? "muerta" : o.result });
  }
  const isBad = (r: Outcome) => BAD.includes(r), isGood = (r: Outcome) => GOOD.includes(r);
  const baseBad = rows.length ? rows.filter((r) => isBad(r.result)).length / rows.length : null;
  const map = new Map<string, RuleStat>();
  for (const r of rows) for (const k of r.snap.flagged) {
    const [rule, title] = k.split("|");
    const x = map.get(k) ?? { key: k, rule, title, n: 0, bad: 0, good: 0, badPct: 0, lift: null };
    x.n++; if (isBad(r.result)) x.bad++; if (isGood(r.result)) x.good++;
    map.set(k, x);
  }
  const rules = [...map.values()].map((x) => {
    const badPct = x.n ? (x.bad / x.n) * 100 : 0;
    return { ...x, badPct, lift: baseBad ? badPct / 100 / baseBad : null };
  }).sort((a, b) => (b.lift ?? 0) - (a.lift ?? 0) || b.n - a.n);
  const verdicts = ["aceptable", "precaucion", "riesgo_alto", "descartar"];
  const byVerdict = verdicts.map((v) => {
    const g = rows.filter((r) => r.snap.verdict === v);
    return { verdict: v, n: g.length, bad: g.filter((r) => isBad(r.result)).length, good: g.filter((r) => isGood(r.result)).length };
  }).filter((x) => x.n);
  return { coins: rows.length, baseBadPct: baseBad == null ? null : baseBad * 100, rules, byVerdict, horizon: used7 >= rows.length / 2 ? "7d" : "24h" };
}
