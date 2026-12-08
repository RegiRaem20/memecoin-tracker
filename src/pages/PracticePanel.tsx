import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { buy, cancel, openOrders, paperPortfolio, sell } from "../core/engine";
import type { AppState } from "../core/types";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { pct, sol, usd } from "../lib/format";
import { describeOrder } from "./Practice";

/** Panel de práctica dentro de la ficha de una moneda. */
export default function PracticePanel({ mint }: { mint: string }) {
  const { state, markets, update, getState, refresh } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [buySol, setBuySol] = useState("0.2");
  const [buyKind, setBuyKind] = useState<"mercado" | "limite">("mercado");
  const [buyMc, setBuyMc] = useState("");
  const [sellPct, setSellPct] = useState("100");
  const [sellKind, setSellKind] = useState<"limite" | "stop">("limite");
  const [sellMc, setSellMc] = useState("");

  const m = markets.get(mint) ?? null;
  const mcNow = m?.marketCapUsd ?? null;
  const p = paperPortfolio(state);
  const pos = p.positions.find((x) => x.mint === mint);
  const value = pos && m?.priceSol ? pos.tokens * m.priceSol : null;
  const open = openOrders(state, mint);

  /** Las órdenes a mercado usan el precio de este mismo momento (se pide a DexScreener al pulsar). */
  async function act(fn: (s: AppState, m: MarketData | null) => AppState, done: string, needsFreshPrice: boolean) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const fresh = needsFreshPrice ? await refresh() : null;
      const before = getState();
      const next = fn(before, fresh?.get(mint) ?? markets.get(mint) ?? null);
      update(() => next);
      const lastFill = next.paper.fills.length > before.paper.fills.length ? next.paper.fills.at(-1) : undefined;
      setInfo(lastFill ? `${done} Comisiones: ${sol(lastFill.feeSol, 4)}, impacto: ${pct(lastFill.impactPct)}.` : done);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card stack" style={{ marginTop: 24 }}>
      <div className="header-row">
        <h2 style={{ margin: 0 }}>Práctica</h2>
        <Link to="/practica" className="small">Disponibles: {sol(p.available)} · ver cartera</Link>
      </div>
      {pos ? (
        <p>
          Posición: coste {sol(pos.costSol)}, valor ahora {sol(value)}
          {value != null && <> ({pct(((value - pos.costSol) / pos.costSol) * 100)})</>}
        </p>
      ) : (
        <p className="muted small">Sin posición en esta moneda.</p>
      )}

      <form className="row wrap" onSubmit={(e) => {
        e.preventDefault();
        act((s, mk) => buy(s, mint, Number(buySol), buyKind, Number(buyMc) || null, mk, new Date()),
          buyKind === "mercado" ? "Compra hecha." : "Orden de compra creada.", buyKind === "mercado");
      }}>
        <label>SOL<input type="number" min="0.001" step="0.001" value={buySol} onChange={(e) => setBuySol(e.target.value)} /></label>
        <label>Tipo
          <select value={buyKind} onChange={(e) => setBuyKind(e.target.value as "mercado" | "limite")}>
            <option value="mercado">A mercado (ya)</option>
            <option value="limite">Límite (si baja a…)</option>
          </select>
        </label>
        {buyKind === "limite" && (
          <label>Market cap $<input type="number" min="1" value={buyMc} placeholder={mcNow ? String(Math.round(mcNow * 0.85)) : ""} onChange={(e) => setBuyMc(e.target.value)} required /></label>
        )}
        <button disabled={busy}>Comprar</button>
      </form>

      {pos && (
        <>
          <div className="row wrap">
            {[25, 50, 100].map((x) => (
              <button key={x} className="secondary" disabled={busy}
                onClick={() => act((s, mk) => sell(s, mint, x / 100, "mercado", null, mk, new Date()), `Vendido el ${x}%.`, true)}>
                Vender {x}% ya
              </button>
            ))}
          </div>
          <form className="row wrap" onSubmit={(e) => {
            e.preventDefault();
            act((s, mk) => sell(s, mint, Number(sellPct) / 100, sellKind, Number(sellMc) || null, mk, new Date()), "Orden de venta creada.", false);
          }}>
            <label>% a vender<input type="number" min="1" max="100" value={sellPct} onChange={(e) => setSellPct(e.target.value)} /></label>
            <label>Tipo
              <select value={sellKind} onChange={(e) => setSellKind(e.target.value as "limite" | "stop")}>
                <option value="limite">Toma de beneficios (si sube a…)</option>
                <option value="stop">Stop-loss (si baja a…)</option>
              </select>
            </label>
            <label>Market cap $<input type="number" min="1" value={sellMc} placeholder={mcNow ? String(Math.round(mcNow * (sellKind === "limite" ? 2 : 0.7))) : ""} onChange={(e) => setSellMc(e.target.value)} required /></label>
            <button disabled={busy}>Crear orden</button>
          </form>
        </>
      )}

      {open.length > 0 && (
        <table>
          <tbody>
            {open.map((o) => (
              <tr key={o.id}>
                <td>{describeOrder(o)} a {usd(o.triggerMcUsd)} de MC</td>
                <td><button className="secondary" onClick={() => act((s) => cancel(s, o.id, new Date()), "Orden cancelada.", false)}>Cancelar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {info && <p className="small">{info}</p>}
      {error && <p className="error small">{error}</p>}
      <p className="muted small">
        Las órdenes pendientes se revisan cada minuto con la app abierta. Si la cierras, al volver se comprueban con las velas de lo ocurrido.
      </p>
    </section>
  );
}
