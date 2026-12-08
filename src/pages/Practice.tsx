import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { pct, shortAddr, usd, VERDICT_LABEL } from "../lib/format";
import { loadPaperState, paperAction, sol } from "../lib/paper";

type State = Awaited<ReturnType<typeof loadPaperState>>;

export default function Practice() {
  const [s, setS] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetSol, setResetSol] = useState("2");

  async function load() {
    try {
      setS(await loadPaperState());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);

  async function act(body: Record<string, unknown>) {
    setError(null);
    try {
      await paperAction(body);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  if (!s) return <p className="muted">Cargando…</p>;
  const m = s.metrics;
  const name = (mint: string) => s.symbols.get(mint) ?? shortAddr(mint);
  const open = s.orders.filter((o) => o.status === "abierta");

  return (
    <>
      <h1>Práctica</h1>
      {error && <p className="error">{error}</p>}
      <section className="grid">
        <Stat label="Valor total" value={sol(s.equity)} />
        <Stat label="Resultado" value={`${sol(s.equity - s.account.startingSol)} (${pct(((s.equity - s.account.startingSol) / s.account.startingSol) * 100)})`} />
        <Stat label="SOL disponibles" value={sol(s.available)} />
        <Stat label="Saldo inicial" value={sol(s.account.startingSol, 2)} />
      </section>

      <h2>Posiciones abiertas</h2>
      {s.positions.length === 0 ? <p className="muted">Ninguna. Abre la ficha de una moneda para comprar.</p> : (
        <table>
          <thead><tr><th>Moneda</th><th>Coste</th><th>Valor ahora</th><th>Resultado</th><th>MC ahora</th></tr></thead>
          <tbody>
            {s.positions.map((p) => {
              const lp = s.prices.get(p.mint);
              const value = lp?.priceSol != null ? p.tokens * lp.priceSol : null;
              return (
                <tr key={p.mint}>
                  <td><Link to={`/token/${p.mint}`}>{name(p.mint)}</Link></td>
                  <td>{sol(p.costSol)}</td>
                  <td>{sol(value)}</td>
                  <td>{value == null ? "—" : `${pct(((value - p.costSol) / p.costSol) * 100)}`}</td>
                  <td>{usd(lp?.mcUsd)}</td>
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
                <td>{usd(o.trigger_mc_usd)}</td>
                <td><button className="secondary" onClick={() => act({ action: "cancel", orderId: o.id })}>Cancelar</button></td>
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
        <Stat label="Tamaño medio por operación" value={`${pct(m.avgSizePct)} del saldo`} />
      </section>
      {m.avgSizePct != null && m.avgSizePct > 15 && (
        <p className="error small">Tu tamaño medio supera el 10–15% del saldo que recomienda el vault (X2).</p>
      )}
      {Object.keys(m.byVerdict).length > 0 && (
        <table>
          <thead><tr><th>Veredicto al entrar</th><th>Operaciones</th><th>Resultado</th></tr></thead>
          <tbody>
            {Object.entries(m.byVerdict).map(([v, x]) => (
              <tr key={v}><td>{VERDICT_LABEL[v] ?? "Sin veredicto"}</td><td>{x.trades}</td><td>{sol(x.pnlSol)}</td></tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Historial</h2>
      {s.trades.length === 0 && s.fills.length === 0 ? <p className="muted">Sin operaciones todavía.</p> : (
        <table>
          <thead><tr><th>Cuándo</th><th>Moneda</th><th>Operación</th><th>SOL</th><th>MC</th><th>Comisiones</th><th>Impacto</th></tr></thead>
          <tbody>
            {s.fills.map((f) => (
              <tr key={f.id}>
                <td>{new Date(f.at).toLocaleString("es-ES")}</td>
                <td><Link to={`/token/${f.mint}`}>{name(f.mint)}</Link></td>
                <td>{f.side === "compra" ? "Compra" : "Venta"}</td>
                <td>{sol(f.sol)}</td>
                <td>{usd(f.mc_usd)}</td>
                <td>{sol(f.fee_sol, 4)}</td>
                <td>{pct(f.impact_pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Reiniciar la cuenta</h2>
      <div className="card row">
        <input type="number" min="0.01" step="0.01" value={resetSol} onChange={(e) => setResetSol(e.target.value)} />
        <button className="secondary" onClick={() => {
          if (confirm(`¿Empezar de cero con ${resetSol} SOL? El historial anterior se guarda, pero deja de contar.`)) act({ action: "reset", startingSol: Number(resetSol) });
        }}>Empezar de cero</button>
      </div>
      <p className="muted small">Simulación: comisión del 1% por operación, 0,0004 SOL de priority fee y bribe, e impacto en precio según la liquidez. Las órdenes pendientes se revisan cada minuto.</p>
    </>
  );
}

export function describeOrder(o: { side: string; kind: string; sol_amount: number | null; token_fraction: number | null }) {
  if (o.side === "compra") return `Compra límite de ${sol(Number(o.sol_amount), 2)}`;
  const part = `${Math.round(Number(o.token_fraction) * 100)}%`;
  return o.kind === "stop" ? `Stop-loss del ${part}` : `Venta límite del ${part}`;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
