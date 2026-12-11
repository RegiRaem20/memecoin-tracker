import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { dayKey, daysFromHistory, mergeDays } from "../core/daily";
import { usd } from "../lib/format";
import TokenAvatar from "../ui/TokenAvatar";

const DAYS = 14;

/** Tabla de todas las monedas por día: market cap medio de cada día y su cambio. */
export default function Daily() {
  const { state, syncDaily } = useApp();
  const [progress, setProgress] = useState<string | null>(null);
  const tokens = Object.values(state.tokens);
  const days = Array.from({ length: DAYS }, (_, i) => dayKey(Date.now() - (DAYS - 1 - i) * 86_400_000));

  async function updateAll() {
    const list = tokens.filter((t) => t.pairAddress);
    let errors = 0;
    for (let i = 0; i < list.length; i++) {
      setProgress(`Actualizando ${i + 1} de ${list.length}: ${list[i].symbol ?? ""}…`);
      try { await syncDaily(list[i].mint, true); } catch { errors++; }
    }
    setProgress(errors ? `Hecho. ${errors} monedas sin velas diarias (se usan tus mediciones).` : "Hecho.");
  }

  return (
    <>
      <div className="list-head">
        <h1 style={{ margin: "0 auto 0 0" }}>Registro diario</h1>
        {progress && <span className="muted small">{progress}</span>}
        <button onClick={updateAll} disabled={!!progress && !progress.startsWith("Hecho")}>Actualizar todas</button>
      </div>
      <p className="muted small">Market cap medio de cada día (media de máximo, mínimo y cierre de la vela diaria de GeckoTerminal, o de tus mediciones si no hay velas). El color indica cuánto cambió frente al día anterior.</p>
      {tokens.length === 0 ? <p className="muted">Aún no sigues ninguna moneda.</p> : (
        <div className="matrix-wrap">
          <table className="matrix">
            <thead>
              <tr>
                <th>Moneda</th>
                {days.map((d) => <th key={d}>{new Date(`${d}T12:00:00`).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit" })}</th>)}
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => {
                const rec = new Map(mergeDays(daysFromHistory(state.history[t.mint] ?? []), state.daily?.[t.mint] ?? []).map((d) => [d.day, d]));
                return (
                  <tr key={t.mint}>
                    <td><Link to={`/token/${t.mint}`} className="coin"><TokenAvatar t={t} size="sm" /><b>{t.symbol}</b></Link></td>
                    {days.map((d, i) => {
                      const r = rec.get(d);
                      const prev = i > 0 ? rec.get(days[i - 1]) : undefined;
                      const chg = r?.avgMc && prev?.avgMc ? ((r.avgMc - prev.avgMc) / prev.avgMc) * 100 : null;
                      const a = chg == null ? 0 : Math.min(1, Math.abs(chg) / 60);
                      const bg = chg == null ? undefined : chg >= 0 ? `rgba(34,197,94,${0.08 + a * 0.45})` : `rgba(239,68,68,${0.08 + a * 0.45})`;
                      return (
                        <td key={d} style={{ background: bg }} title={chg == null ? "" : `${chg > 0 ? "+" : ""}${chg.toFixed(1)}% vs día anterior`}>
                          {r ? <><b>{usd(r.avgMc)}</b>{chg != null && <div className="small">{chg > 0 ? "+" : ""}{chg.toLocaleString("es-ES", { maximumFractionDigits: 0 })}%</div>}</> : <span className="muted">·</span>}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
