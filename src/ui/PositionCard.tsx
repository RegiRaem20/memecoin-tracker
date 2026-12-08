import type { EntryInfo, LivePnl } from "../core/live";
import { ago, sol, usd } from "../lib/format";
import { AnimatedNumber } from "./Animated";

const signedSol = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : ""}${sol(n, 3)}`);
const signedUsd = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : n < 0 ? "−" : ""}${usd(Math.abs(n))}`);
const signedPct = (n: number | null) => (n == null ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`);

/** Tarjeta grande con cuánto llevas ganado o perdido en esta moneda, en directo. */
export default function PositionCard({ pnl, mcNow, entry }: { pnl: LivePnl; mcNow: number | null; entry: EntryInfo | null }) {
  const entryMc = entry?.avgMc ?? pnl.entryMc;
  const up = pnl.pnlSol >= 0;
  // Barra: dónde está el MC actual entre la mitad de tu entrada y el doble.
  const ratio = entryMc && mcNow ? Math.log2(mcNow / entryMc) : 0; // -1 = mitad, +1 = doble
  const fill = Math.max(-1, Math.min(1, ratio));
  return (
    <section className={`poscard ${up ? "win" : "loss"}`}>
      <div className="poscard-main">
        <span className="eyebrow">Tu posición · en directo</span>
        {entry && (
          <span className="when">
            Entraste el {new Date(entry.firstAt).toLocaleString("es-ES", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} ({ago(entry.firstAt)})
            {entry.buys > 1 ? ` · ${entry.buys} compras, última ${ago(entry.lastAt)}` : ""}
          </span>
        )}
        <AnimatedNumber value={pnl.pnlPct} format={signedPct} className="poscard-pct" />
        <div className="poscard-sub">
          <AnimatedNumber value={pnl.pnlSol} format={signedSol} />
          <span className="dot">·</span>
          <AnimatedNumber value={pnl.pnlUsd} format={signedUsd} />
          <span className="mult">{pnl.multiple.toLocaleString("es-ES", { maximumFractionDigits: 2 })}x</span>
        </div>
      </div>
      <div className="poscard-meter" title="Market cap actual frente a tu entrada (de la mitad al doble)">
        <div className="meter-track">
          <div className="meter-mid" />
          <div className={`meter-fill ${fill >= 0 ? "up" : "down"}`} style={fill >= 0 ? { left: "50%", width: `${fill * 50}%` } : { right: "50%", width: `${-fill * 50}%` }} />
        </div>
        <div className="meter-labels"><span>½ entrada</span><span>entrada {usd(entryMc)}</span><span>2x</span></div>
      </div>
      <div className="poscard-grid">
        <div><span>Invertido</span><b>{sol(pnl.costSol)}</b></div>
        <div><span>Vale ahora</span><b><AnimatedNumber value={pnl.valueSol} format={(n) => sol(n)} /></b></div>
        <div><span>Si vendes todo ya</span><b>{sol(pnl.exitSol)}</b></div>
        <div><span>MC entrada → ahora</span><b>{usd(entryMc)} → {usd(mcNow)}</b></div>
      </div>
    </section>
  );
}
