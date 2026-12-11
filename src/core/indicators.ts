// Indicadores de análisis técnico calculados en el navegador a partir de las velas.

export function ema(values: number[], n: number): (number | null)[] {
  const k = 2 / (n + 1);
  const out: (number | null)[] = [];
  let prev: number | null = null;
  values.forEach((v, i) => {
    if (i < n - 1) { out.push(null); return; }
    if (prev == null) prev = values.slice(0, n).reduce((a, b) => a + b, 0) / n;
    else prev = v * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}

export function sma(values: number[], n: number): (number | null)[] {
  return values.map((_, i) => (i < n - 1 ? null : values.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n));
}

/** RSI de Wilder. */
export function rsi(values: number[], n = 14): (number | null)[] {
  const out: (number | null)[] = values.map(() => null);
  if (values.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = values[i] - values[i - 1];
    if (d >= 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  out[n] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = n + 1; i < values.length; i++) {
    const d = values[i] - values[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function macd(values: number[], fast = 12, slow = 26, signal = 9) {
  const f = ema(values, fast), s = ema(values, slow);
  const line = values.map((_, i) => (f[i] != null && s[i] != null ? (f[i] as number) - (s[i] as number) : null));
  const start = line.findIndex((x) => x != null);
  const sig: (number | null)[] = values.map(() => null);
  if (start >= 0) {
    const e = ema(line.slice(start) as number[], signal);
    e.forEach((v, i) => { sig[start + i] = v; });
  }
  const hist = line.map((l, i) => (l != null && sig[i] != null ? l - (sig[i] as number) : null));
  return { line, signal: sig, hist };
}

export function bollinger(values: number[], n = 20, mult = 2) {
  const mid = sma(values, n);
  const upper: (number | null)[] = [], lower: (number | null)[] = [];
  values.forEach((_, i) => {
    if (mid[i] == null) { upper.push(null); lower.push(null); return; }
    const w = values.slice(i - n + 1, i + 1);
    const sd = Math.sqrt(w.reduce((a, v) => a + (v - (mid[i] as number)) ** 2, 0) / n);
    upper.push((mid[i] as number) + mult * sd);
    lower.push((mid[i] as number) - mult * sd);
  });
  return { mid, upper, lower };
}

export interface Bar { o: number; h: number; l: number; c: number; v?: number }

export interface Signal { name: string; value: string; tone: "alcista" | "bajista" | "neutral"; detail: string }

export interface TaSummary {
  bias: "alcista" | "bajista" | "neutral";
  score: number; // -100 (muy bajista) … +100 (muy alcista)
  signals: Signal[];
  support: number;
  resistance: number;
  high: number;
  low: number;
  fromHighPct: number;
  volatilityPct: number;
}

const last = <T,>(a: (T | null)[]) => { for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) return a[i] as T; return null; };
const prevOf = <T,>(a: (T | null)[]) => { let seen = false; for (let i = a.length - 1; i >= 0; i--) if (a[i] != null) { if (seen) return a[i] as T; seen = true; } return null; };
const f1 = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 1 });

/** Resumen de análisis técnico (no es una recomendación). */
export function summarize(bars: Bar[]): TaSummary | null {
  if (bars.length < 30) return null;
  const c = bars.map((b) => b.c);
  const price = c[c.length - 1];
  const e9 = last(ema(c, 9))!, e21 = last(ema(c, 21))!;
  const r = last(rsi(c))!;
  const m = macd(c);
  const h = last(m.hist), hPrev = prevOf(m.hist);
  const bb = bollinger(c);
  const up = last(bb.upper)!, lo = last(bb.lower)!, mid = last(bb.mid)!;
  const recent = bars.slice(-60);
  const high = Math.max(...bars.map((b) => b.h));
  const low = Math.min(...bars.map((b) => b.l));
  const support = Math.min(...recent.map((b) => b.l));
  const resistance = Math.max(...recent.map((b) => b.h));
  const rets = c.slice(-30).map((v, i, a) => (i ? Math.log(v / a[i - 1]) : 0)).slice(1);
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const vol = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length) * 100;
  const vols = bars.map((b) => b.v ?? 0);
  const vNow = vols.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const vAvg = vols.slice(-50).reduce((a, b) => a + b, 0) / Math.min(50, vols.length);

  const signals: Signal[] = [
    {
      name: "Tendencia (EMA 9 / 21)",
      value: e9 > e21 ? "EMA 9 sobre EMA 21" : "EMA 9 bajo EMA 21",
      tone: e9 > e21 && price > e21 ? "alcista" : e9 < e21 && price < e21 ? "bajista" : "neutral",
      detail: `Precio ${price > e21 ? "por encima" : "por debajo"} de la EMA 21.`,
    },
    {
      name: "RSI 14",
      value: f1(r),
      tone: r > 70 ? "bajista" : r < 30 ? "alcista" : r >= 50 ? "alcista" : "bajista",
      detail: r > 70 ? "Sobrecompra: riesgo de retroceso." : r < 30 ? "Sobreventa: posible rebote." : r >= 50 ? "Fuerza compradora moderada." : "Fuerza vendedora moderada.",
    },
    {
      name: "MACD",
      value: h == null ? "—" : h > 0 ? "Histograma positivo" : "Histograma negativo",
      tone: h == null ? "neutral" : h > 0 ? "alcista" : "bajista",
      detail: h != null && hPrev != null && Math.sign(h) !== Math.sign(hPrev) ? `Cruce ${h > 0 ? "alcista" : "bajista"} reciente.` : h != null && hPrev != null ? (Math.abs(h) > Math.abs(hPrev) ? "El impulso crece." : "El impulso se apaga.") : "",
    },
    {
      name: "Bandas de Bollinger",
      value: price > up ? "Sobre la banda alta" : price < lo ? "Bajo la banda baja" : price > mid ? "Mitad alta" : "Mitad baja",
      tone: price > up ? "bajista" : price < lo ? "alcista" : price > mid ? "alcista" : "bajista",
      detail: `Anchura de las bandas: ${f1(((up - lo) / mid) * 100)}% ${(up - lo) / mid < 0.06 ? "(compresión: suele venir un movimiento fuerte)" : ""}`.trim(),
    },
    {
      name: "Volumen",
      value: vAvg > 0 ? `${f1(vNow / vAvg)}x la media` : "—",
      tone: vAvg > 0 && vNow > vAvg * 1.5 ? (c[c.length - 1] >= c[c.length - 6] ? "alcista" : "bajista") : "neutral",
      detail: vAvg > 0 && vNow > vAvg * 1.5 ? "Volumen fuerte en las últimas velas." : "Volumen normal o flojo.",
    },
  ];
  const pts = signals.reduce((a, s) => a + (s.tone === "alcista" ? 1 : s.tone === "bajista" ? -1 : 0), 0);
  const score = Math.round((pts / signals.length) * 100);
  return {
    bias: score >= 30 ? "alcista" : score <= -30 ? "bajista" : "neutral",
    score, signals, support, resistance, high, low,
    fromHighPct: ((price - high) / high) * 100,
    volatilityPct: vol,
  };
}
