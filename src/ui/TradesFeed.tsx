import { useMemo, useRef, useState } from "react";
import { flowSummary, multiWallet, walletStats, whaleThreshold, type Trade } from "../core/trades";
import { shortAddr, usd } from "../lib/format";
import { useApp } from "../core/AppContext";
import { hitsByWallet } from "../core/wallets";

type Filter = "todas" | "compras" | "ventas" | "ballenas" | "multi";
const FILTERS: [Filter, string][] = [["todas", "Todas"], ["compras", "Compras"], ["ventas", "Ventas"], ["ballenas", "Ballenas"], ["multi", "Multi-wallet"]];

const hhmmss = (ms: number) => new Date(ms).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
const num = (n: number, d = 2) => n.toLocaleString("es-ES", { maximumFractionDigits: d });
const compact = (n: number) => (n >= 1e9 ? `${num(n / 1e9)}B` : n >= 1e6 ? `${num(n / 1e6)}M` : n >= 1e3 ? `${num(n / 1e3, 1)}K` : num(n, 0));
const since = (ms: number) => {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min` : `${Math.floor(s / 3600)} h`;
};

interface Props {
  trades: Trade[];
  error: string | null;
  /** Supply (MC / precio) para mostrar el MC de cada operación. */
  supply: number | null;
  quoteSymbol?: string;
}

export default function TradesFeed({ trades, error, supply, quoteSymbol = "SOL", mint }: Props & { mint: string }) {
  const { state, update } = useApp();
  const follow = state.wallets ?? {};
  const toggleFollow = (w: string) => {
    if (follow[w]) { update((s) => { const x = { ...(s.wallets ?? {}) }; delete x[w]; return { ...s, wallets: x }; }); return; }
    const label = prompt("Nombre para esta wallet (p. ej. «KOL Ansem»):", shortAddr(w));
    if (label === null) return;
    update((s) => ({ ...s, wallets: { ...(s.wallets ?? {}), [w]: { label: label.trim() || shortAddr(w), addedAt: Date.now() } } }));
  };
  const followedHere = hitsByWallet((state.walletHits?.[mint] ?? []).filter((h) => follow[h.wallet]));
  const [filter, setFilter] = useState<Filter>("todas");
  const [wallet, setWallet] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const mounted = useRef(Date.now());

  const th = useMemo(() => whaleThreshold(trades), [trades]);
  const stats = useMemo(() => walletStats(trades), [trades]);
  const clusters = useMemo(() => multiWallet(trades), [trades]);
  const inCluster = useMemo(() => new Set(clusters.flatMap((c) => c.trades.map((t) => t.id))), [clusters]);
  const sum = useMemo(() => flowSummary(trades), [trades]);

  const rows = trades.filter((t) =>
    (!wallet || t.wallet === wallet) &&
    (filter === "todas" || (filter === "compras" && t.kind === "buy") || (filter === "ventas" && t.kind === "sell") ||
      (filter === "ballenas" && t.usd >= th) || (filter === "multi" && inCluster.has(t.id))));
  const buyPct = sum.buyUsd + sum.sellUsd > 0 ? (sum.buyUsd / (sum.buyUsd + sum.sellUsd)) * 100 : 50;

  return (
    <section className="feed">
      <div className="ta-head">
        <div>
          <span className="eyebrow">Transacciones · GeckoTerminal</span>
          <h2>Feed en directo</h2>
        </div>
        <span className="muted small">
          {trades.length ? `${trades.length} operaciones en los últimos ${sum.spanMin < 60 ? `${Math.round(sum.spanMin)} min` : `${num(sum.spanMin / 60, 1)} h`} · se actualiza cada 20 s` : error ? "" : "Cargando…"}
        </span>
      </div>
      {error && !trades.length && <p className="muted small">No se pudieron leer las operaciones ({error}). Se reintenta solo.</p>}

      {trades.length > 0 && (
        <>
          <div className="flow">
            <div className="flow-bar"><i className="up" style={{ width: `${buyPct}%` }} /><i className="down" style={{ width: `${100 - buyPct}%` }} /></div>
            <div className="flow-kpis">
              <div><span>Compras</span><b className="up">{sum.buys} · {usd(sum.buyUsd)}</b></div>
              <div><span>Ventas</span><b className="down">{sum.sells} · {usd(sum.sellUsd)}</b></div>
              <div><span>Flujo neto</span><b className={sum.netUsd >= 0 ? "up" : "down"}>{sum.netUsd >= 0 ? "+" : "−"}{usd(Math.abs(sum.netUsd))}</b></div>
              <div><span>Wallets</span><b>{sum.wallets}</b></div>
              <div><span>Ballenas (≥ {usd(th)})</span><b>{sum.whales}</b></div>
              <div><span>Multi-wallet</span><b className={clusters.length ? "down" : ""}>{clusters.length}</b></div>
            </div>
          </div>

          {followedHere.length > 0 && (
            <div className="kol-alert">
              <b>★ Wallets que sigues en esta moneda:</b>
              <div className="mw-list">
                {followedHere.map((h) => (
                  <button key={h.wallet} className="kol-item" onClick={() => setWallet(h.wallet)}>
                    {follow[h.wallet]?.label}: <span className="up">{h.buys} compras {usd(h.buyUsd)}</span> · <span className="down">{h.sells} ventas {usd(h.sellUsd)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {clusters.length > 0 && (
            <div className="mw-alert">
              <b>⚠ Posible multi-wallet:</b> {clusters.length} {clusters.length === 1 ? "vez" : "veces"} varias wallets compraron casi la misma cantidad en el mismo segundo.
              <div className="mw-list">
                {clusters.slice(0, 4).map((c) => (
                  <button key={c.at + c.wallets.join()} className="mw-item" onClick={() => setFilter("multi")}>
                    <span className="mono">{hhmmss(c.at)}</span> · {c.wallets.length} wallets · {usd(c.usd)} · diferencia {num(c.spreadPct, 1)}%
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="feed-tools">
            <div className="seg">
              {FILTERS.map(([k, l]) => <button key={k} className={filter === k ? "on" : ""} onClick={() => setFilter(k)}>{l}</button>)}
            </div>
            {wallet && <button className="chip on" onClick={() => setWallet(null)}>Wallet {shortAddr(wallet)} ✕</button>}
          </div>

          <div className="feed-table">
            <div className="ft-row ft-head"><span>Hace</span><span>Tipo</span><span>USD</span><span>{quoteSymbol}</span><span>Tokens</span><span>MC</span><span>Wallet</span><span /></div>
            {rows.slice(0, limit).map((t) => {
              const w = stats.get(t.wallet);
              const n = w ? w.buys + w.sells : 1;
              const whale = t.usd >= th;
              return (
                <div key={t.id} className={`ft-row ${t.kind} ${follow[t.wallet] ? "kol" : ""} ${whale ? "whale" : ""} ${inCluster.has(t.id) ? "mw" : ""} ${t.at > mounted.current ? "fresh" : ""}`}>
                  <span className="muted" title={hhmmss(t.at)}>{since(t.at)}</span>
                  <span className={t.kind === "buy" ? "up" : "down"}>{t.kind === "buy" ? "Compra" : "Venta"}</span>
                  <span className={t.kind === "buy" ? "up" : "down"}>{whale && "🐋 "}{usd(t.usd)}</span>
                  <span>{num(t.quote, 3)}</span>
                  <span>{compact(t.tokens)}</span>
                  <span>{supply ? usd(t.priceUsd * supply) : "—"}</span>
                  <span>
                    <button className={`star ${follow[t.wallet] ? "on" : ""}`} onClick={() => toggleFollow(t.wallet)} title={follow[t.wallet] ? "Dejar de seguir" : "Seguir esta wallet"}>{follow[t.wallet] ? "★" : "☆"}</button>
                    {follow[t.wallet] ? <button className="link wlabel" onClick={() => setWallet(t.wallet)}>{follow[t.wallet].label}</button> :
                    <button className="link mono" onClick={() => setWallet(t.wallet)} title="Ver solo esta wallet">{shortAddr(t.wallet)}</button>}
                    {n > 1 && <span className="wcount" title={`${w?.buys} compras, ${w?.sells} ventas`}>×{n}</span>}
                    {inCluster.has(t.id) && <span className="wcount mwtag">MW</span>}
                  </span>
                  <a href={`https://solscan.io/tx/${t.tx}`} target="_blank" rel="noreferrer" title="Ver en Solscan">↗</a>
                </div>
              );
            })}
          </div>
          {rows.length > limit && <button className="secondary small-btn" onClick={() => setLimit(limit + 100)}>Ver más ({rows.length - limit})</button>}
          {wallet && stats.get(wallet) && (() => { const w = stats.get(wallet)!; return (
            <p className="small muted">Esta wallet: {w.buys} compras ({usd(w.boughtUsd)}) y {w.sells} ventas ({usd(w.soldUsd)}). <a href={`https://solscan.io/account/${wallet}`} target="_blank" rel="noreferrer">Ver en Solscan</a> · <a href={`https://gmgn.ai/sol/address/${wallet}`} target="_blank" rel="noreferrer">GMGN</a></p>
          ); })()}
        </>
      )}
    </section>
  );
}
