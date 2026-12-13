import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { currentFills, openOrders } from "../core/engine";
import { quote } from "../core/live";
import { shortAddr, usd } from "../lib/format";
import { AnimatedNumber, ChangePill } from "../ui/Animated";
import TokenAvatar from "../ui/TokenAvatar";
import TradeChart from "../ui/TradeChart";

const KEY = "memecoin-tracker-multi";
type Layout = 2 | 4 | 6;

export default function Multi() {
  const { state, markets, lastRefresh } = useApp();
  const all = Object.values(state.tokens).sort((a, b) => Number(b.active) - Number(a.active) || b.addedAt.localeCompare(a.addedAt));
  const [cfg, setCfg] = useState<{ layout: Layout; slots: string[] }>(() => {
    try { return JSON.parse(localStorage.getItem(KEY) ?? ""); } catch { return { layout: 4, slots: [] }; }
  });
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);
  // Rellena huecos con tus monedas activas.
  const keep = cfg.slots.slice(0, cfg.layout).map((x) => (x && state.tokens[x] ? x : ""));
  const spare = all.filter((t) => !keep.includes(t.mint));
  let k = 0;
  const slots = Array.from({ length: cfg.layout }, (_, i) => keep[i] || spare[k++]?.mint || "");
  const setSlot = (i: number, mint: string) => setCfg((c) => { const s = [...slots]; s[i] = mint; return { ...c, slots: s }; });

  return (
    <>
      <div className="list-head">
        <h1>Multigráfico</h1>
        <div className="seg">
          {([2, 4, 6] as Layout[]).map((n) => <button key={n} className={cfg.layout === n ? "on" : ""} onClick={() => setCfg((c) => ({ ...c, layout: n }))}>{n} gráficos</button>)}
        </div>
      </div>
      <p className="muted small">Velas de GeckoTerminal (gratis, con límite de llamadas): con 6 gráficos la primera carga tarda unos segundos. Haz clic en un nivel para crear órdenes desde la ficha de cada moneda.</p>
      {!all.length && <p className="muted">Añade monedas desde el inicio para verlas aquí.</p>}
      <div className={`multi l${cfg.layout}`}>
        {slots.map((mint, i) => {
          const t = state.tokens[mint];
          const m = mint ? markets.get(mint) : undefined;
          const q = t ? quote(state, mint, m) : null;
          return (
            <div key={i} className="multi-cell">
              <div className="multi-head">
                {t && <TokenAvatar t={t} size="sm" />}
                <select value={mint} onChange={(e) => setSlot(i, e.target.value)}>
                  <option value="">— Elige moneda —</option>
                  {all.map((x) => <option key={x.mint} value={x.mint}>{x.symbol ?? shortAddr(x.mint)}</option>)}
                </select>
                {q && <AnimatedNumber value={q.mcUsd} format={usd} className="multi-mc" />}
                {m && <ChangePill label="1h" value={m.change?.h1} />}
                {m && <ChangePill label="24h" value={m.change?.h24} />}
                {t && <Link to={`/token/${mint}`} className="multi-open">Ficha ↗</Link>}
              </div>
              {t && q ? (
                <TradeChart
                  key={mint}
                  compact
                  height={cfg.layout === 2 ? 380 : 260}
                  pool={t.pairAddress}
                  history={state.history[mint] ?? []}
                  market={m}
                  lastRefresh={lastRefresh}
                  fills={currentFills(state).filter((f) => f.mint === mint)}
                  orders={openOrders(state, mint)}
                  entryMc={null}
                  mcPerSol={q.mcPerSol}
                  usdPerSol={q.usdPerSol}
                />
              ) : <div className="multi-empty muted">Elige una moneda</div>}
            </div>
          );
        })}
      </div>
    </>
  );
}
