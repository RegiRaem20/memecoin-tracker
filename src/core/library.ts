// Biblioteca: huella de cada moneda, desenlace a 24 h y 7 días, medidor de muerte, cementerio y parecidos.
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { DayRec } from "./daily";
import type { AppState, Fingerprint, OnchainPoint, Point, Token } from "./types";

export function fingerprint(t: Token, m: MarketData, now = Date.now()): Fingerprint {
  const mc = m.marketCapUsd;
  const b = m.extra?.buysH1, s = m.extra?.sellsH1;
  return {
    at: now,
    mc,
    liqPct: m.liquidityUsd != null && mc ? (m.liquidityUsd / mc) * 100 : null,
    volLiq: m.volume24hUsd != null && m.liquidityUsd ? m.volume24hUsd / m.liquidityUsd : null,
    ageMin: t.pairCreatedAt ? (now - t.pairCreatedAt) / 60_000 : null,
    buyRatio: b != null && s != null && b + s > 0 ? b / (b + s) : null,
    h1: m.change?.h1 ?? null,
    phase: t.phase,
  };
}

/** MC más cercano a un instante, con las mediciones guardadas o, si no, el registro diario. */
function mcAt(points: Point[], days: DayRec[], at: number): number | null {
  let best: Point | null = null;
  for (const p of points) if (p[3] != null && (!best || Math.abs(p[0] - at) < Math.abs(best[0] - at))) best = p;
  if (best && Math.abs(best[0] - at) < 3 * 3600_000) return best[3];
  const d = days.find((x) => x.day === new Date(at).toISOString().slice(0, 10)) ?? null;
  return d?.avgMc ?? null;
}

export type Outcome = "rug" | "muerta" | "runner" | "sube" | "lateral" | "baja" | "pendiente";
export const OUTCOME_TEXT: Record<Outcome, string> = {
  rug: "Rug", muerta: "Muerta", runner: "Runner", sube: "Subió", lateral: "Lateral", baja: "Bajó", pendiente: "Pendiente",
};

export function classify(changePct: number): Outcome {
  if (changePct <= -90) return "rug";
  if (changePct <= -70) return "muerta";
  if (changePct >= 100) return "runner";
  if (changePct >= 25) return "sube";
  if (changePct <= -25) return "baja";
  return "lateral";
}

export function outcome(s: AppState, mint: string, hours: number, now = Date.now()): { result: Outcome; changePct: number | null } {
  const t = s.tokens[mint];
  const start = s.prints?.[mint]?.at ?? (t ? new Date(t.addedAt).getTime() : null);
  if (!start) return { result: "pendiente", changePct: null };
  const target = start + hours * 3600_000;
  if (now < target) return { result: "pendiente", changePct: null };
  const pts = s.history[mint] ?? [], days = s.daily?.[mint] ?? [];
  const a = s.prints?.[mint]?.mc ?? mcAt(pts, days, start);
  const b = mcAt(pts, days, target);
  if (!a || !b) return { result: "pendiente", changePct: null };
  const ch = ((b - a) / a) * 100;
  return { result: classify(ch), changePct: ch };
}

export interface Death { score: number; level: "viva" | "enferma" | "agonizando" | "muerta"; reasons: string[]; fromPeakPct: number | null }

/** Medidor de muerte (0 = viva, 100 = muerta). */
export function deathMeter(m: MarketData | undefined, points: Point[], days: DayRec[], oc: OnchainPoint[] = []): Death {
  const reasons: string[] = [];
  let score = 0;
  const mc = m?.marketCapUsd ?? [...points].reverse().find((p) => p[3] != null)?.[3] ?? null;
  const supply = m?.marketCapUsd && m.priceUsd ? m.marketCapUsd / m.priceUsd : null;
  const peak = Math.max(0, ...points.map((p) => p[3] ?? 0), ...(supply ? days.map((d) => d.high * supply) : days.map((d) => d.avgMc ?? 0)));
  const fromPeak = peak && mc ? ((mc - peak) / peak) * 100 : null;
  if (fromPeak != null && fromPeak < -50) {
    const pts = Math.min(40, ((-fromPeak - 50) / 45) * 40);
    score += pts;
    reasons.push(`Ha caído un ${Math.round(-fromPeak)}% desde su máximo`);
  }
  const volH1 = m?.extra?.volumeH1;
  if (volH1 != null && mc) {
    const r = (volH1 / mc) * 100;
    if (r < 0.5) { score += 25; reasons.push("Casi sin volumen en la última hora"); }
    else if (r < 2) { score += 10; reasons.push("Volumen de la última hora bajo"); }
  }
  const liq = m?.liquidityUsd;
  if (liq != null) {
    if (liq < 1500) { score += 25; reasons.push("Liquidez casi a cero"); }
    else if (liq < 5000) { score += 10; reasons.push("Liquidez muy baja"); }
  }
  const b = m?.extra?.buysH1, s = m?.extra?.sellsH1;
  if (b != null && s != null && b + s >= 5 && s > b * 2) { score += 8; reasons.push("Las ventas doblan a las compras"); }
  if (b != null && s != null && b + s < 5) { score += 10; reasons.push("Apenas operaciones en la última hora"); }
  if (oc.length >= 2 && oc[oc.length - 1].top10Pct - oc[0].top10Pct > 10) { score += 7; reasons.push("Los holders grandes se están quedando con más supply"); }
  score = Math.round(Math.min(100, score));
  return { score, level: score >= 75 ? "muerta" : score >= 50 ? "agonizando" : score >= 25 ? "enferma" : "viva", reasons, fromPeakPct: fromPeak };
}

/** Parecido entre dos huellas (0–100). */
export function similarity(a: Fingerprint, b: Fingerprint): number | null {
  const lg = (x: number | null) => (x == null || x <= 0 ? null : Math.log10(x));
  const dims: [number | null, number | null, number][] = [
    [lg(a.mc), lg(b.mc), 1.0],
    [a.liqPct, b.liqPct, 1 / 15],
    [lg(a.volLiq), lg(b.volLiq), 1.0],
    [lg(a.ageMin), lg(b.ageMin), 0.8],
    [a.buyRatio, b.buyRatio, 4],
    [a.h1, b.h1, 1 / 40],
  ];
  let d = 0, n = 0;
  for (const [x, y, w] of dims) if (x != null && y != null) { d += ((x - y) * w) ** 2; n++; }
  if (n < 3) return null;
  const dist = Math.sqrt(d / n);
  return Math.round(100 * Math.exp(-dist * 1.6) * (a.phase === b.phase ? 1 : 0.85));
}

export interface Grave {
  mint: string; symbol: string | null; name: string | null; imageUrl: string | null;
  diedAt: number; reasons: string[]; print: Fingerprint | null; peakMc: number | null; lastMc: number | null; addedAt: string;
}

export interface Similar { mint: string; symbol: string | null; score: number; dead: boolean; outcome: Outcome; changePct: number | null }

/** Monedas anteriores más parecidas a una huella, con su desenlace. */
export function findSimilar(s: AppState, mint: string, print: Fingerprint, graves: Record<string, Grave>, n = 4): Similar[] {
  const out: Similar[] = [];
  const seen = new Set<string>();
  for (const g of Object.values(graves)) {
    if (g.mint === mint || !g.print) continue;
    const sc = similarity(print, g.print);
    if (sc != null) { out.push({ mint: g.mint, symbol: g.symbol, score: sc, dead: true, outcome: "muerta", changePct: g.peakMc && g.lastMc ? ((g.lastMc - g.peakMc) / g.peakMc) * 100 : null }); seen.add(g.mint); }
  }
  for (const [k, p] of Object.entries(s.prints ?? {})) {
    if (k === mint || seen.has(k) || !s.tokens[k]) continue;
    const sc = similarity(print, p);
    if (sc == null) continue;
    const o = outcome(s, k, 24 * 7).result !== "pendiente" ? outcome(s, k, 24 * 7) : outcome(s, k, 24);
    out.push({ mint: k, symbol: s.tokens[k]?.symbol ?? null, score: sc, dead: false, outcome: o.result, changePct: o.changePct });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, n);
}
