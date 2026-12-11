import { Link } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { lastKnown } from "../core/history";
import { usd } from "../lib/format";
import TokenAvatar from "./TokenAvatar";

/** Cinta de precios en movimiento con las monedas que sigues. */
export default function Ticker() {
  const { state, markets } = useApp();
  const items = Object.values(state.tokens).filter((t) => t.active).map((t) => {
    const m = markets.get(t.mint);
    return { t, mc: m?.marketCapUsd ?? lastKnown(state.history[t.mint] ?? [], 3), ch: m?.change?.h1 ?? null };
  });
  if (items.length === 0) return null;
  const row = items.map(({ t, mc, ch }) => (
    <Link key={t.mint} to={`/token/${t.mint}`} className="tick">
      <TokenAvatar t={t} size="sm" /> <b>{t.symbol}</b> {usd(mc)}{" "}
      {ch != null && <span className={ch >= 0 ? "up" : "down"}>{ch >= 0 ? "▲" : "▼"} {Math.abs(ch).toLocaleString("es-ES", { maximumFractionDigits: 1 })}%</span>}
    </Link>
  ));
  const dur = Math.max(20, items.length * 6);
  return (
    <div className="ticker-tape">
      <div className="tape" style={{ animationDuration: `${dur}s` }}><span className="tape-half">{row}</span><span className="tape-half" aria-hidden>{row}</span></div>
    </div>
  );
}
