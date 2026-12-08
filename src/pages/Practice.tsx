import { useState } from "react";
import { Link } from "react-router-dom";
import { metrics } from "../../supabase/functions/_shared/paper.ts";
import { useApp } from "../core/AppContext";
import { cancel, currentFills, openOrders, paperPortfolio, reset } from "../core/engine";
import type { Order } from "../core/types";
import { pct, shortAddr, sol, usd } from "../lib/format";

export default function Practice() {
  const { state, markets, update, getState } = useApp();
  const [resetSol, setResetSol] = useState(String(state.paper.startingSol));
  const [error, setError] = useState<string | null>(null);

  const p = paperPortfolio(state);
  const m = metrics(p.trades, state.paper.startingSol);
  const name = (mint: string) => state.tokens[mint]?.symbol ?? shortAddr(mint);
  const lastPriceSol = (mint: string) => markets.get(mint)?.priceSol ?? state.history[mint]?.at(-1)?.[2] ?? null;
  const lastMc = (mint: string) => markets.get(mint)?.marketCapUsd ?? state.history[mint]?.at(-1)?.[3] ?? null;
  const openValue = p.positions.reduce((s, x) => s + x.tokens * (lastPriceSol(x.mint) ?? 0), 0);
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
      <section className="grid">
        <Stat label="Valor total" value={sol(equity)} />
        <Stat label="Resultado" value={`${sol(equity - start)} (${pct(((equity - start) / start) * 100)})`} />
        <Stat label="SOL disponibles" value={sol(p.available)} />
        <Stat label="Saldo inicial" value={sol(start, 2)} />
      </section>

      <h2>Posiciones abiertas</h2>
      {p.positions.length === 0 ? <p className="muted">Ninguna. Abre la ficha de una moneda para comprar.</p> : (
        <table>
          <thead><tr><th>Moneda</th><th>Coste</th><th>Valor ahora</th><th>Resultado</th><th>MC ahora</th></tr></thead>
          <tbody>
            {p.positions.map((x) => {
              const ps = lastPriceSol(x.mint);
              const value = ps != null ? x.tokens * ps : null;
              return (
                <tr key={x.mint}>
                  <td><Link to={`/token/${x.mint}`}>{name(x.mint)}</Link></td>
                  <td>{sol(x.costSol)}</td>
                  <td>{sol(value)}</td>
                  <td className={value == null ? "" : value >= x.costSol ? "up" : "down"}>{value == null ? "—" : pct(((value - x.costSol) / x.costSol) * 100)}</td>
                  <td>{usd(lastMc(x.mint))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h2>Órdenes pendientes</h2>
      {open.length === 0 ? <p className="muted">Ninguna.</p> : (
        <table>
          <thead><tr><th>Moneda</th><th>Orden</th><th>Market cap</th><th></th></tr></thead>
          <tbody>
            {open.map((o) => (
              <tr key={o.id}>
                <td><Link to={`/token/${o.mint}`}>{name(o.mint)}</Link></td>
                <td>{describeOrder(o)}</td>
                <td>{usd(o.triggerMcUsd)}</td>
                <td><button className="secondary" onClick={() => update((s) => cancel(s, o.id, new Date()))}>Cancelar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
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
