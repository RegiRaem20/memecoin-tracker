import type { ChartTf } from "../core/gecko";
import { summarize, type Bar } from "../core/indicators";
import { usd } from "../lib/format";

const BIAS = { alcista: "Sesgo alcista", bajista: "Sesgo bajista", neutral: "Sin dirección clara" };

/** Resumen del análisis técnico de las velas que se ven en el gráfico. */
export default function TaPanel({ bars, tf, mcNow }: { bars: Bar[]; tf: ChartTf | null; mcNow: number | null }) {
  const t = summarize(bars);
  if (!t) return (
    <section className="tapanel"><h2>Análisis técnico</h2><p className="muted small">Hacen falta al menos 30 velas. Elige «Velas» en el gráfico.</p></section>
  );
  const pos = mcNow != null && t.resistance > t.support ? Math.max(0, Math.min(100, ((mcNow - t.support) / (t.resistance - t.support)) * 100)) : null;
  return (
    <section className={`tapanel ${t.bias}`}>
      <div className="ta-head">
        <div>
          <span className="eyebrow">Análisis técnico · velas de {tf ?? "las mediciones guardadas"}</span>
          <h2>{BIAS[t.bias]}</h2>
        </div>
        <div className="gauge" title="De −100 (muy bajista) a +100 (muy alcista)">
          <div className="gauge-track"><i style={{ left: `${(t.score + 100) / 2}%` }} /></div>
          <div className="gauge-labels"><span>Bajista</span><b>{t.score > 0 ? "+" : ""}{t.score}</b><span>Alcista</span></div>
        </div>
      </div>
      <div className="ta-grid">
        {t.signals.map((s) => (
          <div key={s.name} className={`ta-sig ${s.tone}`}>
            <span className="muted small">{s.name}</span>
            <b>{s.value}</b>
            <span className="small">{s.detail}</span>
          </div>
        ))}
      </div>
      <div className="ta-levels">
        <div><span>Soporte (60 velas)</span><b className="up">{usd(t.support)}</b></div>
        <div className="ta-range">
          <div className="range-track">{pos != null && <i style={{ left: `${pos}%` }} />}</div>
          <span className="muted small">Dónde está el MC actual entre soporte y resistencia</span>
        </div>
        <div><span>Resistencia (60 velas)</span><b className="down">{usd(t.resistance)}</b></div>
        <div><span>Máximo del gráfico</span><b>{usd(t.high)}</b></div>
        <div><span>Desde el máximo</span><b className={t.fromHighPct < -30 ? "down" : ""}>{t.fromHighPct.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%</b></div>
        <div><span>Volatilidad por vela</span><b>{t.volatilityPct.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%</b></div>
      </div>
      <p className="muted small">Lectura automática de indicadores, no una recomendación. Úsala junto al chequeo de fiabilidad y tu propio análisis.</p>
    </section>
  );
}
