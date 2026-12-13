import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { paperPortfolio } from "../core/engine";
import { narrativeStats } from "../core/narratives";
import { shortAddr, signedPct, sol, usd } from "../lib/format";
import TokenAvatar from "../ui/TokenAvatar";
import MarketNarratives from "../ui/MarketNarratives";

export default function Narratives() {
  const { state, markets } = useApp();
  const closed = paperPortfolio(state).trades;
  const stats = narrativeStats(state, markets, closed);
  const maxAbs = Math.max(1, ...stats.map((s) => Math.abs(s.avgH24 ?? 0)));
  return (
    <>
      <h1>Narrativas</h1>
      <p className="muted">Tus monedas agrupadas por narrativa: cuál se mueve más hoy, cómo te han ido desde que las añadiste, cuántas murieron y qué tal tus operaciones de práctica en cada una. La narrativa se detecta por el nombre; puedes cambiarla en la ficha de cada moneda.</p>
      {!stats.length && <p className="muted">Añade monedas para ver sus narrativas.</p>}
      <div className="narr-grid">
        {stats.map((s) => (
          <div key={s.name} className={`narr-card ${s.avgH24 == null ? "" : s.avgH24 >= 0 ? "hot" : "cold"}`}>
            <div className="narr-top">
              <span className="narr-emoji">{s.emoji}</span>
              <div><b>{s.name}</b><span className="muted small">{s.mints.length} {s.mints.length === 1 ? "moneda" : "monedas"} · MC total {usd(s.mcTotal)}</span></div>
            </div>
            <div className="narr-heat"><i className={(s.avgH24 ?? 0) >= 0 ? "up" : "down"} style={{ width: `${(Math.abs(s.avgH24 ?? 0) / maxAbs) * 100}%` }} /></div>
            <div className="narr-kpis">
              <div><span>Media 24 h</span><b className={(s.avgH24 ?? 0) >= 0 ? "up" : "down"}>{signedPct(s.avgH24)}</b></div>
              <div><span>Media 1 h</span><b className={(s.avgH1 ?? 0) >= 0 ? "up" : "down"}>{signedPct(s.avgH1)}</b></div>
              <div><span>Desde que las añadiste</span><b className={(s.sinceAdded ?? 0) >= 0 ? "up" : "down"}>{signedPct(s.sinceAdded)}</b></div>
              <div><span>Muertas</span><b className={s.dead ? "down" : ""}>{s.dead}</b></div>
              <div><span>Tu práctica</span><b className={s.pnlSol >= 0 ? "up" : "down"}>{s.trades ? `${s.pnlSol > 0 ? "+" : ""}${sol(s.pnlSol)} · ${Math.round((s.wins / s.trades) * 100)}%` : "—"}</b></div>
            </div>
            <div className="narr-coins">
              {s.mints.map((m) => { const t = state.tokens[m]; const h = markets.get(m)?.change?.h24; return (
                <Link key={m} to={`/token/${m}`} className={`narr-coin ${state.graves?.[m] ? "dead" : ""}`}>
                  <TokenAvatar t={t} size="sm" /> {t.symbol ?? shortAddr(m)} <span className={(h ?? 0) >= 0 ? "up" : "down"}>{signedPct(h)}</span>
                </Link>
              ); })}
            </div>
          </div>
        ))}
      </div>
      <MarketNarratives />
    </>
  );
}
