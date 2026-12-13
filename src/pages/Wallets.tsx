import { useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { hitsByWallet } from "../core/wallets";
import { ago, shortAddr, usd } from "../lib/format";
import TokenAvatar from "../ui/TokenAvatar";

const isAddr = (a: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a);

export default function Wallets() {
  const { state, update } = useApp();
  const [addr, setAddr] = useState("");
  const [label, setLabel] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const wallets = Object.entries(state.wallets ?? {}).sort((a, b) => b[1].addedAt - a[1].addedAt);
  const gaps = Object.entries(state.walletGaps ?? {}).filter(([m]) => state.tokens[m]?.active).sort((a, b) => b[1].at - a[1].at);

  function add(e: React.FormEvent) {
    e.preventDefault();
    const a = addr.trim();
    if (!isAddr(a)) { setErr("Eso no parece una dirección de Solana."); return; }
    update((s) => ({ ...s, wallets: { ...(s.wallets ?? {}), [a]: { label: label.trim() || shortAddr(a), addedAt: Date.now() } } }));
    setAddr(""); setLabel(""); setErr(null);
  }
  const rename = (a: string, l: string) => update((s) => ({ ...s, wallets: { ...(s.wallets ?? {}), [a]: { ...s.wallets![a], label: l } } }));
  const remove = (a: string) => update((s) => { const w = { ...(s.wallets ?? {}) }; delete w[a]; return { ...s, wallets: w }; });

  // Actividad de cada wallet en tus monedas.
  const activity = new Map<string, { mint: string; buys: number; sells: number; buyUsd: number; sellUsd: number; last: number }[]>();
  for (const [mint, hits] of Object.entries(state.walletHits ?? {})) {
    for (const h of hitsByWallet(hits)) {
      if (!activity.has(h.wallet)) activity.set(h.wallet, []);
      activity.get(h.wallet)!.push({ mint, ...h });
    }
  }
  const feed = Object.entries(state.walletHits ?? {}).flatMap(([mint, hits]) => hits.map((h) => ({ mint, ...h })))
    .filter((h) => state.wallets?.[h.wallet]).sort((a, b) => b.at - a.at).slice(0, 40);

  return (
    <>
      <h1>Wallets que sigues</h1>
      <p className="muted">Pega wallets de KOLs o de gente que quieras copiar. Con la app abierta, cada 2 minutos se miran las últimas operaciones de tus monedas activas y se apunta cuándo compran o venden (con la ficha de una moneda abierta, cada 20 s).</p>
      <div className="card guard small" role="note">
        <b>Límite de la versión gratis:</b> GeckoTerminal solo da las últimas 300 operaciones de cada moneda. En una moneda muy activa eso son 1 o 2 minutos,
        así que <b>si no ves a una wallet no significa que no haya entrado</b>. Tampoco se ve nada de lo que pase con la app cerrada. Para confirmar, abre la wallet en GMGN o Solscan.
        {gaps.length > 0 && <> Huecos detectados: {gaps.map(([m, g]) => <span key={m} className="gap-chip">{state.tokens[m]?.symbol ?? shortAddr(m)}: {g.count} {g.count === 1 ? "vez" : "veces"}, ~{Math.round(g.totalMin)} min sin ver (último {ago(g.at)})</span>)}</>}
      </div>
      <form className="card row" onSubmit={add}>
        <input placeholder="Dirección de la wallet" value={addr} onChange={(e) => setAddr(e.target.value)} required />
        <input placeholder="Nombre (opcional), p. ej. «KOL Ansem»" value={label} onChange={(e) => setLabel(e.target.value)} style={{ maxWidth: 260 }} />
        <button>Seguir wallet</button>
      </form>
      {err && <p className="error">{err}</p>}
      <p className="muted small">También puedes seguir una wallet desde el feed de cualquier moneda con la ☆.</p>

      {feed.length > 0 && (
        <>
          <h2>Últimos movimientos</h2>
          <div className="feed-table">
            {feed.map((h) => {
              const t = state.tokens[h.mint];
              return (
                <div key={h.tx + h.wallet} className={`ft-row wf ${h.kind}`}>
                  <span className="muted">{ago(h.at).replace("hace ", "")}</span>
                  <span className="wlabel">★ {state.wallets?.[h.wallet]?.label}</span>
                  <span className={h.kind === "buy" ? "up" : "down"}>{h.kind === "buy" ? "Compra" : "Venta"} {usd(h.usd)}</span>
                  <span>{t ? <Link to={`/token/${h.mint}`} className="coin"><TokenAvatar t={t} size="sm" /> {t.symbol}</Link> : shortAddr(h.mint)}</span>
                  <a href={`https://solscan.io/tx/${h.tx}`} target="_blank" rel="noreferrer">↗</a>
                </div>
              );
            })}
          </div>
        </>
      )}

      <h2>Tus wallets ({wallets.length})</h2>
      {!wallets.length && <p className="muted">Aún no sigues ninguna.</p>}
      <div className="wallet-grid">
        {wallets.map(([a, w]) => (
          <div key={a} className="wallet-card">
            <div className="row">
              <input value={w.label} onChange={(e) => rename(a, e.target.value)} />
              <button className="secondary" onClick={() => remove(a)}>Dejar de seguir</button>
            </div>
            <p className="mono small muted">{a} · <a href={`https://solscan.io/account/${a}`} target="_blank" rel="noreferrer">Solscan</a> · <a href={`https://gmgn.ai/sol/address/${a}`} target="_blank" rel="noreferrer">GMGN</a></p>
            {(activity.get(a) ?? []).length ? (
              <ul className="wallet-act">
                {activity.get(a)!.map((x) => (
                  <li key={x.mint}>
                    <Link to={`/token/${x.mint}`}>{state.tokens[x.mint]?.symbol ?? shortAddr(x.mint)}</Link>:{" "}
                    <span className="up">{x.buys} compras ({usd(x.buyUsd)})</span> · <span className="down">{x.sells} ventas ({usd(x.sellUsd)})</span> · {ago(x.last)}
                  </li>
                ))}
              </ul>
            ) : <p className="muted small">Todavía no la he visto operar en tus monedas.</p>}
          </div>
        ))}
      </div>
    </>
  );
}
