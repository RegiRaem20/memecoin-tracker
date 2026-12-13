import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { DayRec } from "../core/daily";
import type { ChartTf } from "../core/gecko";
import { TF_MS } from "../core/gecko";
import type { Bar } from "../core/indicators";
import type { PoolStats, Win } from "../core/pool";
import { usd } from "../lib/format";
import type { FeeEstimate } from "../core/fees";

const pc = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;
const WINS: [Win, string][] = [["m5", "5 min"], ["h1", "1 h"], ["h6", "6 h"], ["h24", "24 h"]];

function Split({ a, b, la, lb }: { a: number; b: number; la: string; lb: string }) {
  const tot = a + b;
  const share = tot ? (a / tot) * 100 : 50;
  return (
    <div className="split">
      <div className="split-bar"><i className="up" style={{ width: `${share}%` }} /><i className="down" style={{ width: `${100 - share}%` }} /></div>
      <div className="split-labels small"><span className="up">{a} {la}</span><span className="down">{b} {lb}</span></div>
    </div>
  );
}

/** Presión compradora, volumen frente a liquidez, caída desde el pico y velocidad del precio. */
export default function MarketPanel({ m, pool, bars, tf, days, mcNow, fees }: {
  m: MarketData | undefined; pool: PoolStats | null; bars: Bar[]; tf: ChartTf | null; days: DayRec[]; mcNow: number | null; fees: FeeEstimate | null;
}) {
  const supply = m?.marketCapUsd && m.priceUsd ? m.marketCapUsd / m.priceUsd : null;
  const peakDaily = supply ? Math.max(0, ...days.map((d) => d.high * supply)) : 0;
  const peak = Math.max(peakDaily, ...bars.map((b) => b.h), mcNow ?? 0);
  const fromPeak = peak && mcNow ? ((mcNow - peak) / peak) * 100 : null;
  const liq = m?.liquidityUsd ?? pool?.reserveUsd ?? null;
  // Velocidad: cambio medio por minuto en las últimas 5 velas y la vela más violenta de la última hora.
  const step = tf ? TF_MS[tf] / 60_000 : null;
  const last5 = bars.slice(-6);
  const speed = step && last5.length >= 2 ? (((last5[last5.length - 1].c - last5[0].c) / last5[0].c) * 100) / (step * (last5.length - 1)) : null;
  const hourBars = step ? bars.slice(-Math.max(1, Math.round(60 / step))) : [];
  const jump = hourBars.reduce((best, b) => {
    const up = (b.h - b.o) / b.o * 100, down = (b.l - b.o) / b.o * 100;
    return Math.abs(up) > Math.abs(best) ? up : Math.abs(down) > Math.abs(best) ? down : best;
  }, 0);

  return (
    <section className="mktpanel">
      <div className="ta-head">
        <div>
          <span className="eyebrow">Flujo de mercado</span>
          <h2>Presión compradora</h2>
        </div>
        {pool && <span className="muted small">Compradores y vendedores únicos: GeckoTerminal</span>}
      </div>
      <div className="mkt-grid">
        {WINS.map(([w, label]) => {
          const t = pool?.tx[w];
          const dsBuys = w === "h24" ? m?.buys24h : w === "h1" ? m?.extra?.buysH1 : null;
          const dsSells = w === "h24" ? m?.sells24h : w === "h1" ? m?.extra?.sellsH1 : null;
          const buys = t?.buys ?? dsBuys ?? null, sells = t?.sells ?? dsSells ?? null;
          const vol = pool?.volume[w] ?? (w === "h24" ? m?.volume24hUsd : w === "h1" ? m?.extra?.volumeH1 : w === "m5" ? m?.extra?.volumeM5 : null) ?? null;
          return (
            <div key={w} className="mkt-card">
              <div className="mkt-title"><b>{label}</b><span className="muted small">vol. {usd(vol)}</span></div>
              {buys != null && sells != null ? <Split a={buys} b={sells} la="compras" lb="ventas" /> : <span className="muted small">sin datos</span>}
              {t && <Split a={t.buyers} b={t.sellers} la="compradores" lb="vendedores" />}
              {vol != null && liq ? <span className="muted small">Volumen / liquidez: <b className={vol / liq > (w === "h24" ? 40 : 10) ? "down" : ""}>{(vol / liq).toLocaleString("es-ES", { maximumFractionDigits: 1 })}x</b></span> : null}
              {t && t.buyers + t.sellers > 0 && <span className="muted small">Operaciones por wallet: <b className={(t.buys + t.sells) / (t.buyers + t.sellers) > 8 ? "down" : ""}>{((t.buys + t.sells) / (t.buyers + t.sellers)).toLocaleString("es-ES", { maximumFractionDigits: 1 })}</b></span>}
            </div>
          );
        })}
      </div>
      <div className="ta-levels">
        <div><span>Máximo de MC registrado</span><b>{usd(peak || null)}</b></div>
        <div className="ta-range">
          <div className="range-track drawdown">{fromPeak != null && <i style={{ left: `${Math.max(0, 100 + fromPeak)}%` }} />}</div>
          <span className="muted small">Caída desde el pico: <b className={fromPeak != null && fromPeak < -50 ? "down" : ""}>{fromPeak == null ? "—" : pc(fromPeak)}</b></span>
        </div>
        <div><span>Velocidad (últimas 5 velas)</span><b className={speed == null ? "" : speed >= 0 ? "up" : "down"}>{speed == null ? "—" : `${pc(speed)}/min`}</b></div>
        <div><span>Vela más violenta (1 h)</span><b className={Math.abs(jump) > 30 ? "down" : ""}>{tf ? pc(jump) : "—"}</b></div>
      </div>
      {fees && (
        <div className={`fees ${fees.verdict ?? ""}`}>
          <div>
            <span className="eyebrow">Fees pagadas frente a MC (R08)</span>
            <b>{fees.feesSol != null ? `${fees.feesSol.toLocaleString("es-ES", { maximumFractionDigits: 1 })} SOL` : usd(fees.feesUsd)}</b>
            <span className="muted small"> estimadas · esperadas ~{fees.expectedSol?.toLocaleString("es-ES", { maximumFractionDigits: 1 }) ?? "—"} SOL</span>
          </div>
          <div className="fees-bar"><i style={{ width: `${Math.min(100, (fees.ratio ?? 0) * 100)}%` }} /><s style={{ left: "70%" }} /></div>
          <p className="muted small">
            {fees.verdict === "muy_bajas" ? "Muy por debajo de lo esperado: el MC puede estar inflado con poco volumen real. " : fees.verdict === "bajas" ? "Algo por debajo de lo esperado. " : fees.verdict === "ok" ? "Acordes al MC. " : ""}
            Estimación con {usd(fees.volumeUsd)} de volumen registrado × {fees.rateLabel}. No incluye priority fees ni propinas (Axiom o GMGN marcan más), así que tómalo como mínimo.
          </p>
        </div>
      )}
    </section>
  );
}
