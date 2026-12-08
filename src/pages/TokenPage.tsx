import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { currentFills } from "../core/engine";
import { ago, PHASE_LABEL, price, PROTOCOL_LABEL, shortAddr, usd } from "../lib/format";
import McChart from "./McChart";
import PracticePanel from "./PracticePanel";

export default function TokenPage() {
  const { mint = "" } = useParams();
  const { state, markets, update } = useApp();
  const navigate = useNavigate();
  const t = state.tokens[mint];
  if (!t) return <p className="muted">No sigues esta moneda. Pega su contrato en la página de inicio.</p>;
  const m = markets.get(mint);
  const history = state.history[mint] ?? [];
  const last = history.at(-1);
  const mc = m?.marketCapUsd ?? last?.[3] ?? null;
  const fills = currentFills(state).filter((f) => f.mint === mint);

  const checks = [
    { ok: t.protocol !== "otro", text: t.protocol !== "otro" ? `Lanzada en ${PROTOCOL_LABEL[t.protocol]}.` : "No se ha lanzado en Pump.fun ni en Bonk (R01 del vault: descartar)." },
    m?.sells24h != null && m.buys24h != null
      ? { ok: m.sells24h > 0 || m.buys24h < 20, text: m.sells24h > 0 ? `${m.sells24h} ventas reales en 24 h: se puede vender.` : `${m.buys24h} compras y ninguna venta en 24 h: posible honeypot (R05).` }
      : null,
  ].filter(Boolean) as { ok: boolean; text: string }[];

  function toggle() {
    update((s) => ({ ...s, tokens: { ...s.tokens, [mint]: { ...t, active: !t.active } } }));
  }
  function remove() {
    if (!confirm("¿Borrar esta moneda y su historial de este navegador? Las operaciones de práctica se conservan.")) return;
    update((s) => {
      const tokens = { ...s.tokens };
      const history = { ...s.history };
      delete tokens[mint];
      delete history[mint];
      return { ...s, tokens, history };
    });
    navigate("/");
  }

  return (
    <>
      <div className="header-row">
        <div>
          <h1>{t.symbol ?? shortAddr(mint)} <span className="muted">{t.name}</span></h1>
          <p className="muted small mono">
            {mint} · <a href={`https://dexscreener.com/solana/${t.pairAddress ?? mint}`} target="_blank" rel="noreferrer">DexScreener</a>
          </p>
        </div>
        <div className="actions">
          <button className="secondary" onClick={toggle}>{t.active ? "Parar seguimiento" : "Reanudar seguimiento"}</button>
          <button className="secondary" onClick={remove}>Borrar</button>
        </div>
      </div>

      <section className="grid">
        <Stat label="Market cap" value={usd(mc)} />
        <Stat label="Precio" value={price(m?.priceUsd ?? last?.[1])} />
        <Stat label="Liquidez" value={usd(m?.liquidityUsd ?? last?.[4])} />
        <Stat label="Volumen 24 h" value={usd(m?.volume24hUsd ?? last?.[5])} />
        <Stat label="Compras / ventas 24 h" value={m ? `${m.buys24h ?? "—"} / ${m.sells24h ?? "—"}` : "—"} />
        <Stat label="Edad del par" value={ago(t.pairCreatedAt)} />
        <Stat label="Protocolo" value={PROTOCOL_LABEL[t.protocol]} />
        <Stat label="Fase" value={PHASE_LABEL[t.phase]} />
      </section>

      <ul className="checks">
        {checks.map((c) => <li key={c.text} className={c.ok ? "ok" : "bad"}>{c.text}</li>)}
        <li className="muted">Holders, authorities y bundles no están disponibles en esta versión sin registros.</li>
      </ul>

      <h2>Market cap</h2>
      <McChart points={history} marks={fills.map((f) => ({ at: new Date(f.at).getTime(), side: f.side }))} />
      <p className="muted small">Línea discontinua: tramo recuperado con velas mientras la app estaba cerrada. Puntos: tus compras (verde) y ventas (rojo).</p>

      <PracticePanel mint={mint} />
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
