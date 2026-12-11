import { Link } from "react-router-dom";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { useApp } from "../core/AppContext";
import { deathMeter, findSimilar, fingerprint, OUTCOME_TEXT, outcome, type Similar } from "../core/library";
import type { Token } from "../core/types";

const LEVEL = { viva: "Viva", enferma: "Enferma", agonizando: "Agonizando", muerta: "Muerta" };
const pc = (n: number | null) => (n == null ? "" : `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { maximumFractionDigits: 0 })}%`);

export function useSimilar(t: Token, m: MarketData | undefined): Similar[] {
  const { state } = useApp();
  const print = state.prints?.[t.mint] ?? (m ? fingerprint(t, m) : null);
  return print ? findSimilar(state, t.mint, print, state.graves ?? {}) : [];
}

/** Aviso grande si la moneda se parece a una del cementerio. */
export function GraveWarning({ similar }: { similar: Similar[] }) {
  const g = similar.find((s) => s.dead && s.score >= 70);
  if (!g) return null;
  return (
    <div className="gravewarn">
      <span className="gw-icon">⚰</span>
      <div>
        <b>Se parece a {g.symbol ?? "una moneda"} del cementerio ({g.score}% de parecido).</b>
        <div className="small">Números de entrada parecidos (MC, liquidez, volumen, edad, compras). Revisa qué falló con aquella antes de entrar. <Link to={`/biblioteca`}>Ver cementerio</Link></div>
      </div>
    </div>
  );
}

/** Medidor de muerte, desenlaces y monedas parecidas. */
export default function LibraryPanel({ t, m, similar }: { t: Token; m: MarketData | undefined; similar: Similar[] }) {
  const { state } = useApp();
  const d = deathMeter(m, state.history[t.mint] ?? [], state.daily?.[t.mint] ?? [], state.onchain?.[t.mint] ?? []);
  const o24 = outcome(state, t.mint, 24), o7 = outcome(state, t.mint, 24 * 7);
  const grave = state.graves?.[t.mint];
  return (
    <section className={`libpanel ${d.level}`}>
      <div className="ta-head">
        <div>
          <span className="eyebrow">Biblioteca</span>
          <h2>Medidor de muerte</h2>
        </div>
        {grave && <span className="tag dead">⚰ En el cementerio desde {new Date(grave.diedAt).toLocaleDateString("es-ES")}</span>}
      </div>
      <div className="death">
        <div className="death-meter">
          <div className="death-track"><i style={{ left: `${d.score}%` }} /></div>
          <div className="gauge-labels"><span>Viva</span><b>{LEVEL[d.level]} · {d.score}</b><span>Muerta</span></div>
        </div>
        <ul className="small">{d.reasons.length ? d.reasons.map((r) => <li key={r}>{r}</li>) : <li>Sin señales de muerte ahora mismo.</li>}</ul>
      </div>
      <div className="outcomes">
        <div><span className="muted small">Desenlace a 24 h</span><b className={`oc ${o24.result}`}>{OUTCOME_TEXT[o24.result]} {pc(o24.changePct)}</b></div>
        <div><span className="muted small">Desenlace a 7 días</span><b className={`oc ${o7.result}`}>{OUTCOME_TEXT[o7.result]} {pc(o7.changePct)}</b></div>
        <span className="muted small">Desde que la añadiste. Rug ≤ −90%, muerta ≤ −70%, runner ≥ +100%.</span>
      </div>
      <h3>Monedas anteriores parecidas</h3>
      {similar.length === 0 ? <p className="muted small">Aún no hay monedas anteriores con las que comparar. Cuantas más sigas, mejor funciona.</p> : (
        <div className="similars">
          {similar.map((x) => (
            <Link key={x.mint} to={state.tokens[x.mint] ? `/token/${x.mint}` : "/biblioteca"} className={`simcard ${x.dead ? "dead" : x.outcome}`}>
              <b>{x.dead ? "⚰ " : ""}{x.symbol ?? "—"}</b>
              <span className="sim-score">{x.score}%</span>
              <span className="small">{x.dead ? "Murió" : OUTCOME_TEXT[x.outcome]} {pc(x.changePct)}</span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
