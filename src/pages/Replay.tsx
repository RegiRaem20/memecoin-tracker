import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { CandlestickSeries, ColorType, createChart, createSeriesMarkers, type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type Time, type UTCTimestamp } from "lightweight-charts";
import { useApp } from "../core/AppContext";
import { fetchCandlesFrom, TF_MS, type Candle, type ChartTf } from "../core/gecko";
import { quote } from "../core/live";
import { equity, newAccount, rBuy, rSell, type ReplayAccount } from "../core/replay";
import type { AppState } from "../core/types";
import { shortAddr, usd } from "../lib/format";

export const replayable = (s: AppState, mint: string) => !!s.tokens[mint]?.pairAddress;
const toChart = (ms: number) => (Math.floor(ms / 1000) - new Date(ms).getTimezoneOffset() * 60) as UTCTimestamp;
const f3 = (n: number) => n.toLocaleString("es-ES", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const pc = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;

export default function Replay() {
  const { mint } = useParams();
  const { state, markets } = useApp();
  const t = mint ? state.tokens[mint] : undefined;
  if (!t) {
    const list = Object.values(state.tokens).filter((x) => x.pairAddress).sort((a, b) => Number(!!state.graves?.[b.mint]) - Number(!!state.graves?.[a.mint]));
    return (
      <>
        <h1>Modo repetición</h1>
        <p className="muted">Elige una moneda y vuelve a jugar sus velas desde el principio, sin ver el futuro. Practica dónde entrarías y saldrías con una cuenta aparte de 1 SOL (no afecta a tu práctica).</p>
        <div className="jchoices">{list.map((x) => <Link key={x.mint} className="chip" to={`/repeticion/${x.mint}`}>▶ {x.symbol ?? shortAddr(x.mint)}{state.graves?.[x.mint] ? " ⚰" : ""}</Link>)}</div>
      </>
    );
  }
  const q = quote(state, t.mint, markets.get(t.mint));
  return <ReplayGame key={t.mint} pool={t.pairAddress!} start={t.pairCreatedAt ?? new Date(t.addedAt).getTime() - 6 * 3600_000} symbol={t.symbol ?? shortAddr(t.mint)} mcPerSol={q.mcPerSol} dead={!!state.graves?.[t.mint]} />;
}

function ReplayGame({ pool, start, symbol, mcPerSol, dead }: { pool: string; start: number; symbol: string; mcPerSol: number | null; dead: boolean }) {
  const [tf, setTf] = useState<ChartTf>("5m");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [i, setI] = useState(30);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const [acc, setAcc] = useState<ReplayAccount>(newAccount());
  const [hide, setHide] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const k = mcPerSol ?? 1;
  const unit = (v: number) => (mcPerSol ? usd(v * k) : `${v.toExponential(3)} SOL`);

  useEffect(() => {
    setErr(null); setCandles([]); setI(30); setAcc(newAccount()); setPlaying(false);
    fetchCandlesFrom(pool, tf, start).then((c) => { setCandles(c); if (c.length < 40) setErr("Hay pocas velas en este tramo; prueba otra temporalidad."); }).catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  }, [pool, tf, start]);

  useEffect(() => {
    if (!box.current) return;
    const ch = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#9aa3b5", fontFamily: "Inter, system-ui, sans-serif", attributionLogo: true },
      grid: { vertLines: { color: "rgba(255,255,255,0.05)" }, horzLines: { color: "rgba(255,255,255,0.05)" } },
      rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true, rightOffset: 8 },
      localization: { locale: "es-ES", priceFormatter: (v: number) => (mcPerSol ? usd(v) : v.toExponential(2)) },
    });
    series.current = ch.addSeries(CandlestickSeries, { upColor: "#22c55e", downColor: "#ef4444", wickUpColor: "#22c55e", wickDownColor: "#ef4444", borderVisible: false });
    markers.current = createSeriesMarkers(series.current, []);
    chart.current = ch;
    return () => { markers.current?.detach(); ch.remove(); chart.current = null; series.current = null; };
  }, [mcPerSol]);

  const shown = candles.slice(0, Math.min(i, candles.length));
  useEffect(() => {
    series.current?.setData(shown.map((c) => ({ time: toChart(c.at), open: c.open * k, high: c.high * k, low: c.low * k, close: c.close * k })));
    markers.current?.setMarkers(acc.trades.filter((x) => x.i < shown.length).map((x) => ({
      time: toChart(candles[x.i].at), position: x.side === "compra" ? "belowBar" : "aboveBar", color: x.side === "compra" ? "#22c55e" : "#ef4444",
      shape: x.side === "compra" ? "arrowUp" : "arrowDown", text: `${x.side === "compra" ? "Compra" : "Venta"} ${x.sol.toLocaleString("es-ES", { maximumFractionDigits: 2 })} SOL`,
    })));
    if (shown.length) chart.current?.timeScale().scrollToRealTime();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown.length, acc.trades.length, candles]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setI((x) => { if (x >= candles.length) { setPlaying(false); return x; } return x + 1; }), 1000 / speed);
    return () => clearInterval(id);
  }, [playing, speed, candles.length]);

  const cur = shown.at(-1);
  const price = cur?.close ?? 0;
  const eq = equity(acc, price);
  const done = candles.length > 0 && i >= candles.length;
  const first = candles[0]?.open ?? 0, lastAll = candles.at(-1)?.close ?? 0;
  const maxAll = candles.length ? Math.max(...candles.map((c) => c.high)) : 0;

  return (
    <>
      <div className="list-head">
        <h1>Repetición: {hide ? "???" : symbol} {dead && !hide && <span className="tag dead">⚰ murió</span>}</h1>
        <div className="seg">{(["1m", "5m", "15m", "1h"] as ChartTf[]).map((x) => <button key={x} className={tf === x ? "on" : ""} onClick={() => setTf(x)}>{x}</button>)}</div>
        <label className="small inline-check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} style={{ width: "auto" }} /> Ocultar el nombre</label>
      </div>
      {err && <p className="muted small">{err}</p>}
      <div className="replay-bar">
        <button onClick={() => setPlaying(!playing)} disabled={!candles.length || done}>{playing ? "⏸ Pausa" : "▶ Reproducir"}</button>
        <button className="secondary" onClick={() => setI((x) => Math.min(candles.length, x + 1))} disabled={done}>+1 vela</button>
        <div className="seg">{[1, 2, 5, 10].map((s) => <button key={s} className={speed === s ? "on" : ""} onClick={() => setSpeed(s)}>{s}x</button>)}</div>
        <span className="muted small">Vela {Math.min(i, candles.length)} de {candles.length} · {cur ? new Date(cur.at).toLocaleString("es-ES", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"} · {TF_MS[tf] / 60_000} min por vela</span>
        <button className="secondary" onClick={() => { setI(30); setAcc(newAccount()); setPlaying(false); }}>Reiniciar</button>
      </div>
      <div className="tchart"><div className="tchart-box" ref={box} style={{ height: 460 }} /></div>
      <div className="replay-panel">
        <div className="replay-kpis">
          <div><span>Precio actual</span><b>{cur ? unit(price) : "—"}</b></div>
          <div><span>Tu cuenta</span><b className={eq >= 1 ? "up" : "down"}>{f3(eq)} SOL ({pc((eq - 1) * 100)})</b></div>
          <div><span>SOL libres</span><b>{f3(acc.sol)}</b></div>
          <div><span>En posición</span><b>{f3(acc.tokens * price)} SOL</b></div>
        </div>
        <div className="replay-actions">
          {[0.25, 0.5, 1].map((f) => <button key={f} disabled={!cur || done || acc.sol < 0.001} onClick={() => setAcc(rBuy(acc, f, price, shown.length - 1))}>Comprar {f * 100}%</button>)}
          {[0.5, 1].map((f) => <button key={f} className="sell" disabled={!cur || done || acc.tokens <= 0} onClick={() => setAcc(rSell(acc, f, price, shown.length - 1))}>Vender {f * 100}%</button>)}
        </div>
        {done && (
          <div className="replay-end">
            <b>Fin de la repetición.</b> Tu resultado: <b className={eq >= 1 ? "up" : "down"}>{pc((eq - 1) * 100)}</b>.
            {" "}Comprar al principio y aguantar: <b className={lastAll >= first ? "up" : "down"}>{pc(((lastAll * 0.98 - first) / first) * 100)}</b>.
            {" "}Máximo posible (comprar al inicio y vender en el pico): <b className="up">{pc(((maxAll * 0.98 - first) / first) * 100)}</b>.
            {" "}Si quieres, apunta en el diario de Práctica qué aprendiste.
          </div>
        )}
        <p className="muted small">Comisión simulada del 1% por operación. Esta cuenta no se guarda ni afecta a tu Práctica.</p>
      </div>
    </>
  );
}
