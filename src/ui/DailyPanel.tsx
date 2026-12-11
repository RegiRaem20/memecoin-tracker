import { useEffect, useState } from "react";
import { useApp } from "../core/AppContext";
import { daysFromHistory, mergeDays } from "../core/daily";
import { price, usd } from "../lib/format";

const fmtDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es-ES", { weekday: "short", day: "2-digit", month: "short" });

/** Registro diario de una moneda: precio medio y MC medio de cada día. */
export default function DailyPanel({ mint }: { mint: string }) {
  const { state, syncDaily } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setBusy(true);
    syncDaily(mint).catch((e) => setError(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
  }, [mint, syncDaily]);

  const days = mergeDays(daysFromHistory(state.history[mint] ?? []), state.daily?.[mint] ?? []).slice().reverse();
  const maxMc = Math.max(...days.map((d) => d.avgMc ?? 0), 1);

  return (
    <section className="dailypanel">
      <div className="ta-head">
        <div>
          <span className="eyebrow">Registro diario</span>
          <h2>Precio medio de cada día</h2>
        </div>
        <span className="muted small">{busy ? "Actualizando con velas diarias…" : `${days.length} días guardados`}</span>
      </div>
      {error && <p className="muted small">No se pudieron traer las velas diarias ({error}). Se muestran tus mediciones guardadas.</p>}
      {days.length === 0 ? <p className="muted small">Aún no hay días registrados.</p> : (
        <div className="days">
          {days.map((d, i) => {
            const prev = days[i + 1];
            const chg = prev ? ((d.avgUsd - prev.avgUsd) / prev.avgUsd) * 100 : null;
            const dayChg = ((d.close - d.open) / d.open) * 100;
            return (
              <div key={d.day} className="dayrow">
                <span className="day-date">{fmtDay(d.day)}{d.source === "local" && <span className="muted small"> · tus mediciones</span>}</span>
                <div className="day-bar"><i style={{ width: `${((d.avgMc ?? 0) / maxMc) * 100}%` }} className={dayChg >= 0 ? "up" : "down"} /></div>
                <span><span className="muted small">MC medio</span> <b>{usd(d.avgMc)}</b></span>
                <span><span className="muted small">precio medio</span> <b>{price(d.avgUsd)}</b></span>
                <span className={chg == null ? "muted" : chg >= 0 ? "up" : "down"}>{chg == null ? "—" : `${chg > 0 ? "+" : ""}${chg.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`}<span className="muted small"> vs día ant.</span></span>
                <span className="small muted">mín {usd(d.avgMc && d.low ? d.low * (d.avgMc / d.avgUsd) : null)} · máx {usd(d.avgMc && d.high ? d.high * (d.avgMc / d.avgUsd) : null)}{d.volume ? ` · vol ${usd(d.volume)}` : ""}</span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
