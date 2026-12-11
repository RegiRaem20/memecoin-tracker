import { useState } from "react";
import { Link } from "react-router-dom";
import { metrics } from "../../supabase/functions/_shared/paper.ts";
import { useApp } from "../core/AppContext";
import { currentFills, openOrders, paperPortfolio, reset } from "../core/engine";
import type { Order } from "../core/types";
import { entryInfo, livePnl, quote } from "../core/live";
import OrderRow from "../ui/OrderRow";
import TokenAvatar from "../ui/TokenAvatar";
import Performance from "../ui/Performance";
import { ago, pct, shortAddr, sol, usd } from "../lib/format";
import { AnimatedNumber } from "../ui/Animated";

export default function Practice() {
  const { state, markets, update, getState } = useApp();
  const [resetSol, setResetSol] = useState(String(state.paper.startingSol));
  const [error, setError] = useState<string | null>(null);

  const p = paperPortfolio(state);
  const m = metrics(p.trades, state.paper.startingSol);
  const name = (mint: string) => state.tokens[mint]?.symbol ?? shortAddr(mint);
  const live = p.positions.map((x) => {
    const q = quote(state, x.mint, markets.get(x.mint));
    return { pos: x, q, pnl: livePnl(x, q), entry: entryInfo(currentFills(state), x.mint) };
  });
  const openValue = live.reduce((s, x) => s + (x.pnl?.valueSol ?? 0), 0);
  const usdPerSol = live.find((x) => x.q.usdPerSol)?.q.usdPerSol ?? null;
  const equity = p.cash + openValue;
  const start = state.paper.startingSol;
  const open = openOrders(state);
  const fills = [...currentFills(state)].reverse();

  function doReset() {
    if (!confirm(`¿Empezar de cero con ${resetSol} SOL? El historial anterior se guarda, pero deja de contar.`)) return;
    try {
      const next = reset(getState(), Number(resetSol), new Date());
      update(() => next);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <>
      <h1>Práctica</h1>
      {error && <p className="error">{error}</p>}
      <section className={`equity ${equity >= start ? "win" : "loss"}`}>
        <div>
          <span className="eyebrow">Valor de tu cuenta</span>
          <AnimatedNumber value={equity} format={(n) => sol(n)} className="ticker-big" />
          {usdPerSol && <span className="muted"> ≈ {usd(equity * usdPerSol)}</span>}
        </div>
        <div>
          <span className="eyebrow">Resultado de la sesión</span>
          <AnimatedNumber value={((equity - start) / start) * 100} format={(n) => (n == null ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`)} className="ticker-big" colorBySign />
          <AnimatedNumber value={equity - start} format={(n) => (n == null ? "—" : `${n > 0 ? "+" : ""}${sol(n)}`)} colorBySign />
        </div>
        <div className="equity-side">
          <div><span>Disponibles</span><b>{sol(p.available)}</b></div>
          <div><span>En posiciones</span><b>{sol(openValue)}</b></div>
          <div><span>Saldo inicial</span><b>{sol(start, 2)}</b></div>
        </div>
      </section>

      <h2>Posiciones abiertas</h2>
      {live.length === 0 ? <p className="muted">Ninguna. Abre la ficha de una moneda para comprar.</p> : (
        <div className="poslist">
          {live.map(({ pos: x, q, pnl, entry }) => (
            <Link key={x.mint} to={`/token/${x.mint}`} className={`posrow ${pnl == null ? "" : pnl.pnlSol >= 0 ? "win" : "loss"}`}>
              <div className="posrow-name">
                <TokenAvatar t={state.tokens[x.mint] ?? { symbol: name(x.mint), imageUrl: null }} size="sm" />
                <div><b>{name(x.mint)}</b>{entry && <span className="when">Entraste {fmtWhen(entry.firstAt)}{entry.buys > 1 ? ` · ${entry.buys} compras` : ""}</span>}</div>
              </div>
              <div><span>Invertido</span><b>{sol(x.costSol)}</b></div>
              <div><span>Vale ahora</span><b><AnimatedNumber value={pnl?.valueSol ?? null} format={(n) => sol(n)} /></b></div>
              <div><span>MC entrada → ahora</span><b>{usd(entry?.avgMc ?? pnl?.entryMc)} → {usd(q.mcUsd)}</b></div>
              <div className="posrow-pnl">
                <AnimatedNumber value={pnl?.pnlPct ?? null} format={(n) => (n == null ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`)} className="big" colorBySign />
                <AnimatedNumber value={pnl?.pnlSol ?? null} format={(n) => (n == null ? "—" : `${n > 0 ? "+" : ""}${sol(n)}`)} colorBySign />
                {pnl?.pnlUsd != null && <span className="muted small">{pnl.pnlUsd >= 0 ? "+" : "−"}{usd(Math.abs(pnl.pnlUsd))}</span>}
              </div>
            </Link>
          ))}
        </div>
      )}

      <h2>Órdenes pendientes</h2>
      {open.length === 0 ? <p className="muted">Ninguna.</p> : (
        <div className="orders">{open.map((o) => <OrderRow key={o.id} order={o} symbol={name(o.mint)} />)}</div>
      )}

      <h2>Métricas</h2>
      <section className="grid">
        <Stat label="Operaciones cerradas" value={String(m.closedTrades)} />
        <Stat label="% de acierto" value={pct(m.winRatePct)} />
        <Stat label="Resultado cerrado" value={sol(m.realizedSol)} />
        <Stat label="Múltiplo medio ganadoras" value={m.avgMultipleWinners == null ? "—" : `${m.avgMultipleWinners.toFixed(2)}x`} />
        <Stat label="Múltiplo medio perdedoras" value={m.avgMultipleLosers == null ? "—" : `${m.avgMultipleLosers.toFixed(2)}x`} />
        <Stat label="Peor caída (drawdown)" value={pct(m.maxDrawdownPct)} />
        <Stat label="Tamaño medio por operación" value={m.avgSizePct == null ? "—" : `${pct(m.avgSizePct)} del saldo`} />
      </section>
      {m.avgSizePct != null && m.avgSizePct > 15 && (
        <p className="error small">Tu tamaño medio supera el 10–15% del saldo que recomienda el vault (X2).</p>
      )}

      <Performance trades={p.trades} start={state.paper.startingSol} />

      <h2>Historial</h2>
      {fills.length === 0 ? <p className="muted">Sin operaciones todavía.</p> : (
        <table>
          <thead><tr><th>Cuándo</th><th>Moneda</th><th>Operación</th><th>SOL</th><th>MC</th><th>Comisiones</th><th>Impacto</th></tr></thead>
          <tbody>
            {fills.map((f) => (
              <tr key={f.id}>
                <td>{new Date(f.at).toLocaleString("es-ES")}{f.recovered && <span className="muted small"> (con la app cerrada)</span>}</td>
                <td><Link to={`/token/${f.mint}`}>{name(f.mint)}</Link></td>
                <td>{f.side === "compra" ? "Compra" : "Venta"}</td>
                <td>{sol(f.sol)}</td>
                <td>{usd(f.mcUsd)}</td>
                <td>{sol(f.feeSol, 4)}</td>
                <td>{pct(f.impactPct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Reiniciar la cuenta</h2>
      <div className="card row">
        <input type="number" min="0.01" step="0.01" value={resetSol} onChange={(e) => setResetSol(e.target.value)} />
        <button className="secondary" onClick={doReset}>Empezar de cero</button>
      </div>
      <p className="muted small">
        Simulación: comisión del 1% por operación, 0,0004 SOL de priority fee y bribe, e impacto en precio según la liquidez. Una orden límite
        solo se ejecuta si el precio la atraviesa al menos un 1%.
      </p>
    </>
  );
}

const fmtWhen = (iso: string) =>
  `${new Date(iso).toLocaleString("es-ES", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} (${ago(iso)})`;

export function describeOrder(o: Pick<Order, "side" | "kind" | "solAmount" | "tokenFraction">) {
  if (o.side === "compra") return `Compra límite de ${sol(o.solAmount, 2)}`;
  const part = `${Math.round((o.tokenFraction ?? 0) * 100)}%`;
  return o.kind === "stop" ? `Stop-loss del ${part}` : `Toma de beneficios del ${part}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
