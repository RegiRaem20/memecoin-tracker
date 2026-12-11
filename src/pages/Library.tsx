import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { deathMeter, OUTCOME_TEXT, outcome } from "../core/library";
import { usd } from "../lib/format";
import TokenAvatar from "../ui/TokenAvatar";

const pc = (n: number | null) => (n == null ? "" : `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { maximumFractionDigits: 0 })}%`);
const LEVEL = { viva: "Viva", enferma: "Enferma", agonizando: "Agonizando", muerta: "Muerta" };

export default function Library() {
  const { state, markets, update } = useApp();
  const graves = Object.values(state.graves ?? {}).sort((a, b) => b.diedAt - a.diedAt);
  const rows = Object.values(state.tokens).map((t) => ({
    t,
    d: deathMeter(markets.get(t.mint), state.history[t.mint] ?? [], state.daily?.[t.mint] ?? [], state.onchain?.[t.mint] ?? []),
    o24: outcome(state, t.mint, 24),
    o7: outcome(state, t.mint, 168),
  })).sort((a, b) => b.d.score - a.d.score);
  const counts = rows.reduce<Record<string, number>>((a, r) => { a[r.o24.result] = (a[r.o24.result] ?? 0) + 1; return a; }, {});

  function unbury(mint: string) {
    if (!confirm("¿Sacarla del cementerio? Dejará de usarse para los avisos de parecido.")) return;
    update((s) => { const g = { ...(s.graves ?? {}) }; delete g[mint]; return { ...s, graves: g }; });
  }

  return (
    <>
      <h1>Biblioteca</h1>
      <p className="muted small">Cada moneda guarda su huella al añadirla (MC, liquidez, volumen, edad, compras). Con ella se mide su desenlace a 24 h y 7 días y se compara con las nuevas. Las que mueren van al cementerio, y la app te avisa cuando una nueva se les parece.</p>

      <div className="outcome-summary">
        {(["runner", "sube", "lateral", "baja", "muerta", "rug", "pendiente"] as const).map((k) => (
          <div key={k} className={`oc-box oc ${k}`}><b>{counts[k] ?? 0}</b><span>{OUTCOME_TEXT[k]} a 24 h</span></div>
        ))}
      </div>

      <h2>⚰ Cementerio ({graves.length})</h2>
      {graves.length === 0 ? <p className="muted">Ninguna moneda ha muerto todavía. Entran solas cuando el medidor de muerte llega a «Muerta».</p> : (
        <div className="graves">
          {graves.map((g) => (
            <div key={g.mint} className="grave">
              <div className="grave-top">
                <TokenAvatar t={{ symbol: g.symbol, imageUrl: g.imageUrl }} size="md" />
                <div><b>{g.symbol}</b><div className="muted small">{g.name}</div></div>
              </div>
              <div className="grave-dates small muted">Añadida {new Date(g.addedAt).toLocaleDateString("es-ES")} · murió {new Date(g.diedAt).toLocaleDateString("es-ES")}</div>
              <div className="small">Pico {usd(g.peakMc)} → {usd(g.lastMc)} <b className="down">{g.peakMc && g.lastMc ? pc(((g.lastMc - g.peakMc) / g.peakMc) * 100) : ""}</b></div>
              <ul className="small">{g.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
              {g.print && <div className="muted small">Al añadirla: MC {usd(g.print.mc)}, liquidez {g.print.liqPct?.toFixed(0) ?? "—"}% del MC, {g.print.ageMin != null ? `${Math.round(g.print.ageMin)} min de edad` : ""}</div>}
              <div className="row">
                {state.tokens[g.mint] && <Link to={`/token/${g.mint}`} className="small">Ver ficha</Link>}
                <button className="link small" onClick={() => unbury(g.mint)}>Sacar del cementerio</button>
              </div>
            </div>
          ))}
        </div>
      )}

      <h2>Todas tus monedas</h2>
      <table>
        <thead><tr><th>Moneda</th><th>Medidor de muerte</th><th>Desenlace 24 h</th><th>Desenlace 7 días</th></tr></thead>
        <tbody>
          {rows.map(({ t, d, o24, o7 }) => (
            <tr key={t.mint}>
              <td><Link to={`/token/${t.mint}`} className="coin"><TokenAvatar t={t} size="sm" /><b>{t.symbol}</b></Link></td>
              <td><div className="mini-death"><div className="death-track"><i style={{ left: `${d.score}%` }} /></div><span className={`small lvl ${d.level}`}>{LEVEL[d.level]} {d.score}</span></div></td>
              <td><b className={`oc ${o24.result}`}>{OUTCOME_TEXT[o24.result]} {pc(o24.changePct)}</b></td>
              <td><b className={`oc ${o7.result}`}>{OUTCOME_TEXT[o7.result]} {pc(o7.changePct)}</b></td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
