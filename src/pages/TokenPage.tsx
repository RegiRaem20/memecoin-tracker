import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { currentFills, openOrders, paperPortfolio } from "../core/engine";
import { entryInfo, livePnl, quote } from "../core/live";
import { ago, PHASE_LABEL, price, PROTOCOL_LABEL, shortAddr, usd } from "../lib/format";
import { AnimatedNumber, ChangePill } from "../ui/Animated";
import PositionCard from "../ui/PositionCard";
import TradeChart from "../ui/TradeChart";
import PracticePanel from "./PracticePanel";

export default function TokenPage() {
  const { mint = "" } = useParams();
  const { state, markets, lastRefresh, update } = useApp();
  const navigate = useNavigate();
  const t = state.tokens[mint];
  if (!t) return <p className="muted">No sigues esta moneda. Pega su contrato en la página de inicio.</p>;
  const m = markets.get(mint);
  const history = state.history[mint] ?? [];
  const q = quote(state, mint, m);
  const fills = currentFills(state).filter((f) => f.mint === mint);
  const orders = openOrders(state, mint);
  const pos = paperPortfolio(state).positions.find((x) => x.mint === mint);
  const pnl = pos ? livePnl(pos, q) : null;
  const entry = pnl ? entryInfo(fills, mint) : null;
  const buys = m?.buys24h ?? null, sells = m?.sells24h ?? null;
  const buyShare = buys != null && sells != null && buys + sells > 0 ? (buys / (buys + sells)) * 100 : null;

  const checks = [
    { ok: t.protocol !== "otro", text: t.protocol !== "otro" ? `Lanzada en ${PROTOCOL_LABEL[t.protocol]}.` : "No se ha lanzado en Pump.fun ni en Bonk (R01 del vault: descartar)." },
    sells != null && buys != null
      ? { ok: sells > 0 || buys < 20, text: sells > 0 ? `${sells} ventas reales en 24 h: se puede vender.` : `${buys} compras y ninguna venta en 24 h: posible honeypot (R05).` }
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
      <div className="hero">
        <div className="hero-left">
          <div className="avatar">{(t.symbol ?? "?").slice(0, 2).toUpperCase()}</div>
          <div>
            <h1>{t.symbol ?? shortAddr(mint)} <span className="muted">{t.name}</span></h1>
            <p className="muted small mono">
              {shortAddr(mint)} <button className="link" onClick={() => navigator.clipboard?.writeText(mint)} title="Copiar contrato">copiar</button> ·{" "}
              <a href={`https://dexscreener.com/solana/${t.pairAddress ?? mint}`} target="_blank" rel="noreferrer">DexScreener</a> ·{" "}
              <span className="tag">{PROTOCOL_LABEL[t.protocol]}</span> <span className="tag">{PHASE_LABEL[t.phase]}</span>
            </p>
          </div>
        </div>
        <div className="actions">
          <button className="secondary" onClick={toggle}>{t.active ? "Parar seguimiento" : "Reanudar seguimiento"}</button>
          <button className="secondary" onClick={remove}>Borrar</button>
        </div>
      </div>

      <div className="ticker">
        <div>
          <span className="eyebrow">Market cap</span>
          <AnimatedNumber value={q.mcUsd} format={usd} className="ticker-big" />
        </div>
        <div>
          <span className="eyebrow">Precio</span>
          <AnimatedNumber value={q.priceUsd} format={price} className="ticker-mid" />
        </div>
        <div className="pills">
          <ChangePill label="5m" value={m?.change?.m5} />
          <ChangePill label="1h" value={m?.change?.h1} />
          <ChangePill label="6h" value={m?.change?.h6} />
          <ChangePill label="24h" value={m?.change?.h24} />
        </div>
      </div>

      {pnl && <PositionCard pnl={pnl} mcNow={q.mcUsd} entry={entry} />}

      <TradeChart
        pool={t.pairAddress}
        history={history}
        market={m}
        lastRefresh={lastRefresh}
        fills={fills}
        orders={orders}
        entryMc={entry?.avgMc ?? pnl?.entryMc ?? null}
        mcPerSol={q.mcPerSol}
        usdPerSol={q.usdPerSol}
      />

      <section className="grid">
        <Stat label="Liquidez" value={<AnimatedNumber value={q.liquidityUsd} format={usd} />} />
        <Stat label="Volumen 24 h" value={<AnimatedNumber value={m?.volume24hUsd ?? null} format={usd} />} />
        <Stat label="Compras / ventas 24 h" value={
          <>
            <span className="up">{buys ?? "—"}</span> / <span className="down">{sells ?? "—"}</span>
            {buyShare != null && <div className="bsbar"><i style={{ width: `${buyShare}%` }} /></div>}
          </>
        } />
        <Stat label="Liquidez / MC" value={q.liquidityUsd && q.mcUsd ? `${((q.liquidityUsd / q.mcUsd) * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })}%` : "—"} />
        <Stat label="Edad del par" value={ago(t.pairCreatedAt)} />
      </section>

      <ul className="checks">
        {checks.map((c) => <li key={c.text} className={c.ok ? "ok" : "bad"}>{c.text}</li>)}
        <li className="muted">Holders, authorities y bundles no están disponibles en esta versión sin registros.</li>
      </ul>

      <PracticePanel mint={mint} />
    </>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
