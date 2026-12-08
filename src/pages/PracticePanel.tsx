import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { pct, usd } from "../lib/format";
import { loadPaperState, paperAction, sol } from "../lib/paper";
import { describeOrder } from "./Practice";

type State = Awaited<ReturnType<typeof loadPaperState>>;

/** Panel de práctica dentro de la ficha de una moneda. */
export default function PracticePanel({ mint, mcNow, onChange }: { mint: string; mcNow: number | null; onChange?: () => void }) {
  const [s, setS] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [buySol, setBuySol] = useState("0.2");
  const [buyKind, setBuyKind] = useState<"mercado" | "limite">("mercado");
  const [buyMc, setBuyMc] = useState("");
  const [sellPct, setSellPct] = useState("100");
  const [sellKind, setSellKind] = useState<"limite" | "stop">("limite");
  const [sellMc, setSellMc] = useState("");

  async function load() {
    setS(await loadPaperState());
  }
  useEffect(() => {
    load();
  }, [mint]);

  async function act(body: Record<string, unknown>, done: string) {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const r = await paperAction({ mint, ...body });
      setInfo(r?.execution ? `${done} Comisiones: ${sol(r.execution.feeSol, 4)}, impacto: ${pct(r.execution.impactPct)}.` : done);
      await load();
      onChange?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  if (!s) return null;
  const pos = s.positions.find((p) => p.mint === mint);
  const lp = s.prices.get(mint);
  const value = pos && lp?.priceSol != null ? pos.tokens * lp.priceSol : null;
  const open = s.orders.filter((o) => o.mint === mint && o.status === "abierta");

  return (
    <section className="card stack" style={{ marginTop: 24 }}>
      <div className="header-row">
        <h2 style={{ margin: 0 }}>Práctica</h2>
        <Link to="/practica" className="small">Disponibles: {sol(s.available)} · ver cartera</Link>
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
        act({ action: "buy", solAmount: Number(buySol), kind: buyKind, triggerMcUsd: Number(buyMc) }, buyKind === "mercado" ? "Compra hecha." : "Orden de compra creada.");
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
            {[25, 50, 100].map((p) => (
              <button key={p} className="secondary" disabled={busy} onClick={() => act({ action: "sell", fraction: p / 100, kind: "mercado" }, `Vendido el ${p}%.`)}>
                Vender {p}% ya
              </button>
            ))}
          </div>
          <form className="row wrap" onSubmit={(e) => {
            e.preventDefault();
            act({ action: "sell", fraction: Number(sellPct) / 100, kind: sellKind, triggerMcUsd: Number(sellMc) }, "Orden de venta creada.");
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
                <td>{describeOrder(o)} a {usd(o.trigger_mc_usd)} de MC</td>
                <td><button className="secondary" onClick={() => act({ action: "cancel", orderId: o.id }, "Orden cancelada.")}>Cancelar</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {info && <p className="small">{info}</p>}
      {error && <p className="error small">{error}</p>}
      <p className="muted small">Precio de mercado en SOL de DexScreener en el momento de pulsar. Las órdenes límite y los stops se revisan cada minuto.</p>
    </section>
  );
}
