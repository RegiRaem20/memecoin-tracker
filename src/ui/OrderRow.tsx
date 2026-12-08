import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { cancel, modify } from "../core/engine";
import type { Order } from "../core/types";
import { ago, sol, usd } from "../lib/format";

const KIND: Record<string, string> = { limite: "Límite", stop: "Stop-loss" };

export function orderTitle(o: Order) {
  if (o.side === "compra") return `Compra límite · ${sol(o.solAmount, 2)}`;
  const part = `${Math.round((o.tokenFraction ?? 0) * 100)}%`;
  return o.kind === "stop" ? `Stop-loss · vender ${part}` : `Toma de beneficios · vender ${part}`;
}

/** Una orden pendiente, con distancia al precio actual y edición en el sitio. */
export default function OrderRow({ order: o, symbol }: { order: Order; symbol?: string }) {
  const { markets, update, getState } = useApp();
  const m = markets.get(o.mint) ?? null;
  const mcNow = m?.marketCapUsd ?? null;
  const [editing, setEditing] = useState(false);
  const [mc, setMc] = useState(String(Math.round(o.triggerMcUsd ?? 0)));
  const [amount, setAmount] = useState(o.side === "compra" ? String(o.solAmount ?? "") : String(Math.round((o.tokenFraction ?? 0) * 100)));
  const [kind, setKind] = useState<"limite" | "stop">(o.kind === "stop" ? "stop" : "limite");
  const [error, setError] = useState<string | null>(null);

  const dist = mcNow && o.triggerMcUsd ? ((o.triggerMcUsd - mcNow) / mcNow) * 100 : null;
  const tone = o.kind === "stop" ? "stop" : o.side === "compra" ? "buy" : "tp";

  function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      const next = modify(getState(), o.id, {
        triggerMcUsd: Number(mc),
        ...(o.side === "compra" ? { solAmount: Number(amount) } : { tokenFraction: Number(amount) / 100, kind }),
      }, m, new Date());
      update(() => next);
      setEditing(false);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className={`order ${tone}`}>
      <div className="order-main">
        <div>
          {symbol && <Link to={`/token/${o.mint}`} className="order-coin">{symbol}</Link>}
          <b>{orderTitle(o)}</b>
          <span className="muted small"> · creada {ago(o.createdAt)}</span>
        </div>
        <div className="order-target">
          <span className="muted small">se ejecuta a</span> <b>{usd(o.triggerMcUsd)}</b> <span className="muted small">de MC</span>
          {dist != null && (
            <span className={`pill ${dist >= 0 ? "up" : "down"}`}>
              {dist >= 0 ? "+" : ""}{dist.toLocaleString("es-ES", { maximumFractionDigits: 1 })}% desde {usd(mcNow)}
            </span>
          )}
        </div>
        <div className="order-actions">
          {!editing && <button className="secondary" onClick={() => setEditing(true)}>Modificar</button>}
          <button className="secondary" onClick={() => update((s) => cancel(s, o.id, new Date()))}>Cancelar orden</button>
        </div>
      </div>
      {editing && (
        <form className="row wrap order-edit" onSubmit={save}>
          {o.side === "venta" && (
            <label>Tipo
              <select value={kind} onChange={(e) => setKind(e.target.value as "limite" | "stop")}>
                <option value="limite">Toma de beneficios (si sube a…)</option>
                <option value="stop">Stop-loss (si baja a…)</option>
              </select>
            </label>
          )}
          <label>Market cap $<input type="number" min="1" value={mc} onChange={(e) => setMc(e.target.value)} required /></label>
          <label>{o.side === "compra" ? "SOL" : "% a vender"}
            <input type="number" min={o.side === "compra" ? "0.001" : "1"} max={o.side === "compra" ? undefined : "100"} step={o.side === "compra" ? "0.001" : "1"} value={amount} onChange={(e) => setAmount(e.target.value)} required />
          </label>
          <button>Guardar</button>
          <button type="button" className="secondary" onClick={() => { setEditing(false); setError(null); }}>Descartar</button>
        </form>
      )}
      {error && <p className="error small">{error}</p>}
      {!m && editing && <p className="muted small">Esperando el precio actual para validar la orden…</p>}
      <span className="sr-only">{KIND[o.kind]}</span>
    </div>
  );
}
