// Entrada sugerida: zona de compra, stop y objetivos en market cap, a partir de las velas y del chequeo.
// Es una referencia orientativa para practicar, no una recomendación de inversión.
import { ema, rsi, type Bar } from "./indicators";
import type { CheckResult } from "./check";
import type { Death } from "./library";

export type Stance = "zona" | "esperar" | "no_entrar";
export interface EntryPlan {
  stance: Stance;
  title: string;
  zoneLow: number | null;
  zoneHigh: number | null;
  stop: number | null;
  target1: number | null;
  target2: number | null;
  rr: number | null;
  /** % de la cuenta a arriesgar orientativo, según la nota del chequeo. */
  sizePct: number | null;
  reasons: string[];
}

const k = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 2 })}M $` : `${(n / 1e3).toLocaleString("es-ES", { maximumFractionDigits: 1 })}K $`);

function atr(bars: Bar[], n = 14): number {
  const tr = bars.slice(1).map((b, i) => Math.max(b.h - b.l, Math.abs(b.h - bars[i].c), Math.abs(b.l - bars[i].c)));
  const last = tr.slice(-n);
  return last.reduce((a, b) => a + b, 0) / Math.max(1, last.length);
}

/** Distancia máxima del stop por debajo de la zona (%). */
export const MAX_STOP_PCT = 40;

export function suggestEntry(bars: Bar[], mcNow: number | null, check: CheckResult | null, death: Death | null): EntryPlan {
  const empty = { zoneLow: null, zoneHigh: null, stop: null, target1: null, target2: null, rr: null, sizePct: null };
  if (check?.verdict === "descartar") {
    return { ...empty, stance: "no_entrar", title: "No entrar", reasons: check.items.filter((i) => i.veto && i.status === "falla").map((i) => `${i.title}: ${i.detail}`) };
  }
  if (death && (death.level === "muerta" || death.level === "agonizando")) {
    return { ...empty, stance: "no_entrar", title: "No entrar", reasons: [`Medidor de muerte en ${death.score}/100 (${death.level}).`, ...death.reasons] };
  }
  if (bars.length < 30 || !mcNow) {
    return { ...empty, stance: "esperar", title: "Faltan velas", reasons: ["Hacen falta al menos 30 velas en el gráfico para calcular una zona."] };
  }
  const c = bars.map((b) => b.c);
  const e21 = ema(c, 21).at(-1)!, e9 = ema(c, 9).at(-1)!;
  const r = rsi(c).at(-1) ?? 50;
  const a = atr(bars);
  const recent = bars.slice(-60);
  const support = Math.min(...recent.map((b) => b.l));
  const resistance = Math.max(...recent.map((b) => b.h));
  const reasons: string[] = [];
  const uptrend = e9 > e21 && mcNow > e21;

  let zoneLow: number, zoneHigh: number;
  if (uptrend) {
    // Tendencia alcista: comprar el retroceso a la EMA 21.
    zoneHigh = e21 + 0.25 * a;
    zoneLow = Math.max(support, e21 - 0.75 * a);
    reasons.push(`Tendencia alcista (EMA 9 sobre EMA 21): la zona es el retroceso a la EMA 21 (${k(e21)}).`);
  } else {
    // Sin tendencia o bajista: solo cerca del soporte.
    zoneLow = support;
    zoneHigh = support + 0.75 * a;
    reasons.push(`Sin tendencia alcista: la zona está junto al soporte de las últimas 60 velas (${k(support)}).`);
  }
  if (zoneHigh <= zoneLow) zoneHigh = zoneLow * 1.03;
  const mid = (zoneLow + zoneHigh) / 2;
  let stop = Math.min(zoneLow - 1.2 * a, support * 0.97);
  // Con velas muy volátiles el ATR puede ser enorme y dejar el stop absurdo (incluso negativo).
  const floor = zoneLow * (1 - MAX_STOP_PCT / 100);
  const stopCapped = !(stop >= floor);
  if (stopCapped) stop = floor;
  const risk = mid - stop;
  const target1 = Math.max(resistance, mid + 2 * risk);
  const target2 = mid + 3.5 * risk;
  const rr = risk > 0 ? (target1 - mid) / risk : null;
  reasons.push(stopCapped
    ? `Velas muy volátiles (ATR ${k(a)}): el stop se limita a un ${MAX_STOP_PCT}% bajo la zona. Con tanto ruido, mejor tamaño pequeño o no entrar.`
    : `Stop bajo el soporte y 1,2 veces el rango medio de vela (ATR ${k(a)}).`);
  reasons.push(`Objetivo 1 = ${target1 === resistance ? "resistencia reciente" : "2 veces el riesgo"}; objetivo 2 = 3,5 veces el riesgo.`);

  let stance: Stance = mcNow <= zoneHigh * 1.02 && mcNow >= zoneLow * 0.98 ? "zona" : "esperar";
  if (mcNow < stop) { reasons.unshift("El precio ya ha roto el soporte: espera a que forme uno nuevo."); }
  else if (mcNow < zoneLow * 0.98) { reasons.unshift(`El MC actual (${k(mcNow)}) está por debajo de la zona: ha perdido el apoyo. Espera a que la recupere y aguante.`); }
  else if (stance === "esperar") reasons.unshift(`El MC actual (${k(mcNow)}) está un ${Math.round((mcNow / zoneHigh - 1) * 100)}% por encima de la zona: espera el retroceso o pon una orden límite.`);
  if (r > 70) { stance = "esperar"; reasons.push(`RSI ${Math.round(r)}: sobrecompra, mejor no perseguir el precio.`); }
  if (rr != null && rr < 1.5) reasons.push(`Ojo: la relación beneficio/riesgo es baja (${rr.toFixed(1)}).`);

  let sizePct: number | null = null;
  if (check) {
    sizePct = check.verdict === "aceptable" ? 2 : check.verdict === "precaucion" ? 1 : 0.5;
    reasons.push(`Chequeo ${check.score}/100: arriesga como mucho un ${sizePct}% de la cuenta (la distancia al stop decide el tamaño).`);
  }
  const title = stance === "zona" ? "En zona de entrada" : "Esperar retroceso";
  return { stance, title, zoneLow, zoneHigh, stop, target1, target2, rr, sizePct, reasons };
}

/** SOL a usar para arriesgar `riskPct` de la cuenta si el stop salta. */
export function positionSol(accountSol: number, riskPct: number, entryMc: number, stopMc: number): number {
  const loss = (entryMc - stopMc) / entryMc;
  if (!(loss > 0)) return 0;
  return Math.min(accountSol * 0.25, (accountSol * riskPct) / 100 / (loss + 0.02)); // +2% de comisiones e impacto
}
