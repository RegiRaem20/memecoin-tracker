import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries, CandlestickSeries, ColorType, createChart, createSeriesMarkers, CrosshairMode, HistogramSeries, LineSeries, LineStyle,
  type IChartApi, type ISeriesApi, type ISeriesMarkersPluginApi, type SeriesMarker, type Time, type UTCTimestamp,
} from "lightweight-charts";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { applyLive, candlesCached, peekCandles, TF_MS, type Candle, type ChartTf } from "../core/gecko";
import type { FillRec, Order, Point } from "../core/types";
import { price, sol, usd } from "../lib/format";
import { bollinger, ema, macd, rsi, type Bar } from "../core/indicators";

type Mode = "velas" | "linea";

interface Props {
  pool: string | null;
  history: Point[];
  market: MarketData | undefined;
  lastRefresh: number | null;
  fills: FillRec[];
  orders: Order[];
  entryMc: number | null;
  /** Conversión de precio en SOL a market cap en USD y a precio en USD. */
  mcPerSol: number | null;
  usdPerSol: number | null;
  /** Avisa de las velas dibujadas (en MC USD) para el panel de análisis técnico. */
  onBars?: (bars: Bar[], tf: ChartTf | null) => void;
  /** Operaciones grandes del feed (ballenas) para marcarlas en el gráfico. */
  bigTrades?: { at: number; kind: "buy" | "sell"; usd: number }[];
  /** Niveles extra (entrada sugerida, stop, objetivo) en MC USD. */
  levels?: { mc: number; title: string; color: string }[];
  /** Crear una orden de práctica pulsando en el gráfico. Devuelve un mensaje de error o null si fue bien. */
  onOrder?: (o: { side: "compra" | "venta"; kind: "limite" | "stop"; mc: number; sol?: number; fraction?: number }) => string | null;
  /** Dibujar una línea horizontal o crear un aviso en un nivel. */
  onDraw?: (mc: number, label: string) => void;
  onAlert?: (mc: number) => void;
  /** Altura del gráfico principal (por defecto 440). */
  height?: number;
  /** Versión reducida para el multigráfico. */
  compact?: boolean;
}

type Ind = { ema: boolean; bb: boolean; rsi: boolean; macd: boolean };
const IND_KEY = "memecoin-tracker-indicadores";
const IND_LABEL: Record<keyof Ind, string> = { ema: "EMA 9/21", bb: "Bollinger", rsi: "RSI", macd: "MACD" };


const C = { up: "#22c55e", down: "#ef4444", accent: "#7c5cff", text: "#9aa3b5", grid: "rgba(255,255,255,0.05)", buy: "#22c55e", sell: "#ef4444", order: "#f5b942", entry: "#38bdf8" };

/** El gráfico muestra la hora en UTC: desplazamos los tiempos para que se vea la hora local. */
const toChart = (ms: number) => (Math.floor(ms / 1000) - new Date(ms).getTimezoneOffset() * 60) as UTCTimestamp;

const fmtTime = (ms: number) => new Date(ms).toLocaleString("es-ES", { weekday: "short", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
const signed = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;

interface Row { ms: number; t: UTCTimestamp; o: number; h: number; l: number; c: number; v?: number; recovered?: boolean }

export default function TradeChart(p: Props) {
  const [mode, setMode] = useState<Mode>(p.pool ? "velas" : "linea");
  const [tf, setTf] = useState<ChartTf>("5m");
  const [ind, setInd] = useState<Ind>(() => {
    if (p.compact) return { ema: true, bb: false, rsi: false, macd: false };
    try { return { ema: true, bb: false, rsi: true, macd: false, ...JSON.parse(localStorage.getItem(IND_KEY) ?? "{}") }; } catch { return { ema: true, bb: false, rsi: true, macd: false }; }
  });
  useEffect(() => { if (!p.compact) localStorage.setItem(IND_KEY, JSON.stringify(ind)); }, [ind, p.compact]);
  const indKey = `${ind.ema}${ind.bb}${ind.rsi}${ind.macd}`;
  const extra = useRef<{ key: string; s: ISeriesApi<"Line"> | ISeriesApi<"Histogram"> }[]>([]);
  const [candles, setCandles] = useState<Candle[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const main = useRef<ISeriesApi<"Candlestick"> | ISeriesApi<"Area"> | null>(null);
  const vol = useRef<ISeriesApi<"Histogram"> | null>(null);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const rowsRef = useRef<Row[]>([]);
  const fitted = useRef(false);
  const [pick, setPick] = useState<{ x: number; y: number; mc: number } | null>(null);
  const [pickSol, setPickSol] = useState("0.2");
  const [pickPct, setPickPct] = useState("50");
  const [drawLabel, setDrawLabel] = useState("");
  const [pickMsg, setPickMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const propsRef = useRef(p);
  propsRef.current = p;

  // Velas de GeckoTerminal (en SOL).
  useEffect(() => {
    if (mode !== "velas" || !p.pool) return;
    let alive = true;
    const load = async (force: boolean) => {
      setLoading(true);
      try {
        const c = await candlesCached(p.pool!, tf, force ? 0 : 90_000);
        if (alive) { setCandles(c); setError(null); }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    };
    setCandles(peekCandles(p.pool, tf));
    fitted.current = false;
    load(false);
    const timer = setInterval(() => document.visibilityState === "visible" && load(true), 120_000);
    return () => { alive = false; clearInterval(timer); };
  }, [mode, tf, p.pool]);

  // Filas a dibujar, en market cap USD.
  const rows: Row[] = useMemo(() => {
    const k = p.mcPerSol;
    if (mode === "velas") {
      if (!candles || !k) return [];
      let list = candles;
      if (p.market?.priceSol && p.lastRefresh) list = applyLive(list, p.lastRefresh, p.market.priceSol, TF_MS[tf]);
      return list.map((c) => ({ ms: c.at, t: toChart(c.at), o: c.open * k, h: c.high * k, l: c.low * k, c: c.close * k, v: c.volume }));
    }
    const pts = p.history.filter((x) => x[3] != null).map((x) => ({ ms: x[0], mc: x[3] as number, rec: x[6] === 1 }));
    if (p.market?.marketCapUsd != null && p.lastRefresh && (!pts.length || p.lastRefresh > pts[pts.length - 1].ms)) {
      pts.push({ ms: p.lastRefresh, mc: p.market.marketCapUsd, rec: false });
    }
    const out: Row[] = [];
    for (const x of pts) {
      const t = toChart(x.ms);
      if (out.length && out[out.length - 1].t >= t) continue;
      out.push({ ms: x.ms, t, o: x.mc, h: x.mc, l: x.mc, c: x.mc, recovered: x.rec });
    }
    return out;
  }, [mode, candles, p.history, p.market, p.lastRefresh, p.mcPerSol, tf]);
  rowsRef.current = rows;

  // Crear el gráfico (al cambiar de modo se rehace).
  useEffect(() => {
    if (!box.current) return;
    const ch = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: C.text, fontFamily: "Inter, system-ui, sans-serif", attributionLogo: true },
      grid: { vertLines: { color: C.grid }, horzLines: { color: C.grid } },
      crosshair: { mode: CrosshairMode.Magnet, vertLine: { color: "rgba(124,92,255,.6)", labelBackgroundColor: C.accent }, horzLine: { color: "rgba(124,92,255,.6)", labelBackgroundColor: C.accent } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: mode === "velas" ? 0.22 : 0.05 } },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false, rightOffset: 4 },
      // Sin priceFormatter global: cada serie usa su propio formato (el RSI no lleva "$").
      localization: { locale: "es-ES" },
    });
    const priceFormat = { type: "custom" as const, formatter: (v: number) => usd(v), minMove: 0.01 };
    let s: ISeriesApi<"Candlestick"> | ISeriesApi<"Area">;
    if (mode === "velas") {
      s = ch.addSeries(CandlestickSeries, { upColor: C.up, downColor: C.down, wickUpColor: C.up, wickDownColor: C.down, borderVisible: false, priceFormat });
      vol.current = ch.addSeries(HistogramSeries, { priceScaleId: "vol", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
      ch.priceScale("vol").applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
    } else {
      s = ch.addSeries(AreaSeries, { lineColor: C.accent, topColor: "rgba(124,92,255,.45)", bottomColor: "rgba(124,92,255,0)", lineWidth: 2, priceFormat, crosshairMarkerRadius: 5 });
      vol.current = null;
    }
    main.current = s;
    const lineOpts = { lineWidth: 1 as const, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false, priceFormat };
    const ex: { key: string; s: ISeriesApi<"Line"> | ISeriesApi<"Histogram"> }[] = [];
    if (ind.ema) {
      ex.push({ key: "ema9", s: ch.addSeries(LineSeries, { ...lineOpts, color: "#f5b942" }) });
      ex.push({ key: "ema21", s: ch.addSeries(LineSeries, { ...lineOpts, color: "#38bdf8" }) });
    }
    if (ind.bb) {
      ex.push({ key: "bbU", s: ch.addSeries(LineSeries, { ...lineOpts, color: "rgba(167,139,250,.7)", lineStyle: LineStyle.Dashed }) });
      ex.push({ key: "bbM", s: ch.addSeries(LineSeries, { ...lineOpts, color: "rgba(167,139,250,.45)" }) });
      ex.push({ key: "bbL", s: ch.addSeries(LineSeries, { ...lineOpts, color: "rgba(167,139,250,.7)", lineStyle: LineStyle.Dashed }) });
    }
    let pane = 1;
    if (ind.rsi) {
      const r = ch.addSeries(LineSeries, { color: "#a78bfa", lineWidth: 2, priceLineVisible: false, lastValueVisible: true, priceFormat: { type: "custom", formatter: (v: number) => v.toFixed(0), minMove: 1 } }, pane);
      r.createPriceLine({ price: 70, color: "rgba(239,68,68,.5)", lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: "" });
      r.createPriceLine({ price: 30, color: "rgba(34,197,94,.5)", lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: "" });
      ex.push({ key: "rsi", s: r });
      ch.panes()[pane]?.setHeight(90);
      pane++;
    }
    if (ind.macd) {
      const fmt = { type: "custom" as const, formatter: (v: number) => usd(v), minMove: 0.01 };
      ex.push({ key: "macdH", s: ch.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: fmt }, pane) });
      ex.push({ key: "macdL", s: ch.addSeries(LineSeries, { color: "#38bdf8", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, priceFormat: fmt }, pane) });
      ex.push({ key: "macdS", s: ch.addSeries(LineSeries, { color: "#f5b942", lineWidth: 1, priceLineVisible: false, lastValueVisible: false, priceFormat: fmt }, pane) });
      ch.panes()[pane]?.setHeight(90);
    }
    extra.current = ex;
    markers.current = createSeriesMarkers(s, []);
    chart.current = ch;
    fitted.current = false;

    ch.subscribeClick((param) => {
      if (!(propsRef.current.onOrder || propsRef.current.onDraw) || !param.point) return;
      const mc = s.coordinateToPrice(param.point.y);
      if (mc == null || !(mc > 0)) return;
      setPickMsg(null);
      setPick({ x: param.point.x, y: param.point.y, mc: Number(mc) });
    });
    ch.subscribeCrosshairMove((param) => {
      const el = tip.current;
      if (!el) return;
      if (!param.time || !param.point || param.point.x < 0 || param.point.y < 0) { el.style.opacity = "0"; return; }
      const row = rowsRef.current.find((r) => r.t === param.time);
      if (!row) { el.style.opacity = "0"; return; }
      const q = propsRef.current;
      const mc = row.c;
      const ps = q.mcPerSol ? mc / q.mcPerSol : null;
      const pu = ps != null && q.usdPerSol != null ? ps * q.usdPerSol : null;
      const idx = rowsRef.current.indexOf(row);
      const prev = idx > 0 ? rowsRef.current[idx - 1].c : null;
      const chg = mode === "velas" ? ((row.c - row.o) / row.o) * 100 : prev ? ((row.c - prev) / prev) * 100 : null;
      const now = q.market?.marketCapUsd ?? null;
      const lines = [
        `<div class="tip-time">${fmtTime(row.ms)}${row.recovered ? " · recuperado" : ""}</div>`,
        `<div class="tip-big">${usd(mc)} <span class="${chg == null ? "" : chg >= 0 ? "up" : "down"}">${chg == null ? "" : signed(chg)}</span></div>`,
        mode === "velas" ? `<div class="tip-ohlc">A ${usd(row.o)} · Máx ${usd(row.h)} · Mín ${usd(row.l)}</div>` : "",
        `<div>Precio <b>${price(pu)}</b> · <b>${ps == null ? "—" : sol(ps, 9)}</b></div>`,
        row.v ? `<div>Volumen <b>${usd(row.v)}</b></div>` : "",
        now ? `<div>Hasta ahora <b class="${now >= mc ? "up" : "down"}">${signed(((now - mc) / mc) * 100)}</b></div>` : "",
        q.entryMc ? `<div>Frente a tu entrada <b class="${mc >= q.entryMc ? "up" : "down"}">${signed(((mc - q.entryMc) / q.entryMc) * 100)}</b></div>` : "",
      ];
      el.innerHTML = lines.join("");
      const w = box.current!.clientWidth;
      const x = param.point.x + 18 + 240 > w ? param.point.x - 258 : param.point.x + 18;
      el.style.transform = `translate(${Math.max(0, x)}px, ${Math.max(0, param.point.y - 40)}px)`;
      el.style.opacity = "1";
    });

    return () => {
      markers.current?.detach();
      extra.current = [];
      ch.remove();
      chart.current = null;
      main.current = null;
      vol.current = null;
      markers.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, indKey]);

  // Datos.
  useEffect(() => {
    const s = main.current;
    if (!s) return;
    if (mode === "velas") {
      (s as ISeriesApi<"Candlestick">).setData(rows.map((r) => ({ time: r.t, open: r.o, high: r.h, low: r.l, close: r.c })));
      vol.current?.setData(rows.map((r) => ({ time: r.t, value: r.v ?? 0, color: r.c >= r.o ? "rgba(34,197,94,.35)" : "rgba(239,68,68,.35)" })));
    } else {
      (s as ISeriesApi<"Area">).setData(rows.map((r) => ({ time: r.t, value: r.c })));
      const up = rows.length < 2 || rows[rows.length - 1].c >= rows[0].c;
      (s as ISeriesApi<"Area">).applyOptions(up
        ? { lineColor: C.up, topColor: "rgba(34,197,94,.4)", bottomColor: "rgba(34,197,94,0)" }
        : { lineColor: C.down, topColor: "rgba(239,68,68,.4)", bottomColor: "rgba(239,68,68,0)" });
    }
    // Indicadores
    const closes = rows.map((r) => r.c);
    const put = (arr: (number | null)[]) => rows.flatMap((r, i) => (arr[i] == null ? [] : [{ time: r.t, value: arr[i] as number }]));
    const e9 = ema(closes, 9), e21 = ema(closes, 21), bb = bollinger(closes), rs = rsi(closes), md = macd(closes);
    for (const { key, s: x } of extra.current) {
      if (key === "ema9") x.setData(put(e9));
      if (key === "ema21") x.setData(put(e21));
      if (key === "bbU") x.setData(put(bb.upper));
      if (key === "bbM") x.setData(put(bb.mid));
      if (key === "bbL") x.setData(put(bb.lower));
      if (key === "rsi") x.setData(put(rs));
      if (key === "macdL") x.setData(put(md.line));
      if (key === "macdS") x.setData(put(md.signal));
      if (key === "macdH") (x as ISeriesApi<"Histogram">).setData(rows.flatMap((r, i) => (md.hist[i] == null ? [] : [{ time: r.t, value: md.hist[i] as number, color: (md.hist[i] as number) >= 0 ? "rgba(34,197,94,.6)" : "rgba(239,68,68,.6)" }])));
    }
    p.onBars?.(rows.map((r) => ({ o: r.o, h: r.h, l: r.l, c: r.c, v: r.v })), mode === "velas" ? tf : null);
    if (rows.length && !fitted.current) {
      fitted.current = true;
      if (mode === "velas" && rows.length > 120) chart.current?.timeScale().setVisibleLogicalRange({ from: rows.length - 120, to: rows.length + 4 });
      else chart.current?.timeScale().fitContent();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, mode, indKey]);

  // Marcas de compra/venta, tu entrada y órdenes pendientes.
  useEffect(() => {
    const s = main.current;
    if (!s || !rows.length) return;
    const snap = (ms: number) => {
      let best = rows[0];
      for (const r of rows) if (r.ms <= ms) best = r; else break;
      return best.t;
    };
    const ms: SeriesMarker<Time>[] = p.fills
      .map((f) => ({ f, at: new Date(f.at).getTime() }))
      .filter(({ at }) => at >= rows[0].ms - (mode === "velas" ? TF_MS[tf] : 0))
      .sort((a, b) => a.at - b.at)
      .map(({ f, at }) => ({
        time: snap(at),
        position: f.side === "compra" ? "belowBar" : "aboveBar",
        color: f.side === "compra" ? C.buy : C.sell,
        shape: f.side === "compra" ? "arrowUp" : "arrowDown",
        text: `${f.sol.toLocaleString("es-ES", { maximumFractionDigits: 2 })} SOL`,
      }));
    const big: SeriesMarker<Time>[] = (p.bigTrades ?? [])
      .filter((b) => b.at >= rows[0].ms)
      .map((b) => ({
        time: snap(b.at),
        position: b.kind === "buy" ? "belowBar" : "aboveBar",
        color: b.kind === "buy" ? "rgba(34,197,94,.75)" : "rgba(239,68,68,.75)",
        shape: "circle",
        // Sin texto: las cifras se montaban sobre las velas. El tamaño indica lo grande que es (detalle en el feed).
        size: b.usd >= 5000 ? 1.4 : b.usd >= 2000 ? 1 : 0.7,
      }));
    // Las marcas deben ir ordenadas por tiempo.
    markers.current?.setMarkers([...ms, ...big].sort((a, b) => (a.time as number) - (b.time as number)));
    const lines = [
      p.entryMc ? s.createPriceLine({ price: p.entryMc, color: C.entry, lineWidth: 2, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "Tu entrada" }) : null,
      ...p.orders.filter((o) => o.triggerMcUsd).map((o) =>
        s.createPriceLine({ price: o.triggerMcUsd!, color: o.kind === "stop" ? C.sell : C.order, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: `${o.kind === "stop" ? "Stop" : o.side === "compra" ? "Compra lím." : "Venta lím."}` })),
      ...(p.levels ?? []).map((l) => s.createPriceLine({ price: l.mc, color: l.color, lineWidth: 1, lineStyle: LineStyle.LargeDashed, axisLabelVisible: true, title: l.title })),
    ];
    return () => { for (const l of lines) if (l) try { s.removePriceLine(l); } catch { /* gráfico ya destruido */ } };
  }, [rows, p.fills, p.orders, p.entryMc, mode, tf, p.bigTrades, p.levels]);

  const last = rows.at(-1);
  const first = rows[0];
  const rangeChg = last && first ? ((last.c - first.o) / first.o) * 100 : null;

  return (
    <div className="tchart">
      <div className="tchart-bar">
        <div className="seg">
          <button className={mode === "velas" ? "on" : ""} disabled={!p.pool} onClick={() => setMode("velas")}>Velas</button>
          <button className={mode === "linea" ? "on" : ""} onClick={() => setMode("linea")}>Línea</button>
        </div>
        {mode === "velas" && (
          <div className="seg">
            {(["1m", "5m", "15m", "1h"] as ChartTf[]).map((x) => <button key={x} className={tf === x ? "on" : ""} onClick={() => setTf(x)}>{x}</button>)}
          </div>
        )}
        {!p.compact && <div className="seg">
          {(Object.keys(IND_LABEL) as (keyof Ind)[]).map((k) => (
            <button key={k} className={ind[k] ? "on" : ""} onClick={() => setInd((x) => ({ ...x, [k]: !x[k] }))}>{IND_LABEL[k]}</button>
          ))}
        </div>}
        <span className="grow" />
        {rangeChg != null && <span className={`pill ${rangeChg >= 0 ? "up" : "down"}`}><span className="pill-label">en el gráfico</span> {signed(rangeChg)}</span>}
        <span className="live"><i /> {loading ? "cargando…" : "en vivo"}</span>
      </div>
      <div className="tchart-box" ref={box} style={{ height: (p.height ?? 440) + (ind.rsi ? (p.compact ? 70 : 100) : 0) + (ind.macd ? (p.compact ? 70 : 100) : 0) }}>
        <div className="tip" ref={tip} />
        {pick && (p.onOrder || p.onDraw) && (() => {
          const now = p.market?.marketCapUsd ?? null;
          const above = now != null && pick.mc > now;
          const send = (o: Parameters<NonNullable<Props["onOrder"]>>[0], ok: string) => {
            const err = p.onOrder!(o);
            setPickMsg(err ? { ok: false, text: err } : { ok: true, text: ok });
            if (!err) setTimeout(() => setPick(null), 1400);
          };
          const w = box.current?.clientWidth ?? 600;
          return (
            <div className="pick" style={{ left: Math.min(pick.x + 12, w - 290), top: Math.max(8, pick.y - 60) }} onClick={(e) => e.stopPropagation()}>
              <div className="pick-head"><b>{usd(pick.mc)}</b> de MC {now ? <span className={above ? "up" : "down"}>({signed(((pick.mc - now) / now) * 100)} desde ahora)</span> : null}<button className="link" onClick={() => setPick(null)}>✕</button></div>
              {p.onOrder && !above && (
                <div className="pick-row">
                  <input value={pickSol} onChange={(e) => setPickSol(e.target.value)} inputMode="decimal" /> SOL
                  <button onClick={() => send({ side: "compra", kind: "limite", mc: pick.mc, sol: Number(pickSol.replace(",", ".")) }, "Compra límite creada.")}>Comprar si baja aquí</button>
                </div>
              )}
              {p.onOrder && <div className="pick-row">
                <input value={pickPct} onChange={(e) => setPickPct(e.target.value)} inputMode="decimal" /> %
                {above
                  ? <button className="sell" onClick={() => send({ side: "venta", kind: "limite", mc: pick.mc, fraction: Number(pickPct) / 100 }, "Toma de beneficios creada.")}>Vender si sube aquí</button>
                  : <button className="sell" onClick={() => send({ side: "venta", kind: "stop", mc: pick.mc, fraction: Number(pickPct) / 100 }, "Stop creado.")}>Stop loss aquí</button>}
              </div>}
              {p.onDraw && (
                <div className="pick-row">
                  <input className="wide" placeholder="Nombre de la línea" value={drawLabel} onChange={(e) => setDrawLabel(e.target.value)} />
                  <button className="secondary" onClick={() => { p.onDraw!(pick.mc, drawLabel.trim() || (above ? "Resistencia" : "Soporte")); setDrawLabel(""); setPick(null); }}>Dibujar línea</button>
                </div>
              )}
              {p.onAlert && <button className="secondary" onClick={() => { p.onAlert!(pick.mc); setPickMsg({ ok: true, text: `Te aviso cuando ${above ? "suba" : "baje"} a ${usd(pick.mc)}.` }); setTimeout(() => setPick(null), 1400); }}>🔔 Avisarme cuando {above ? "suba" : "baje"} aquí</button>}
              {pickMsg && <p className={`small ${pickMsg.ok ? "up" : "down"}`}>{pickMsg.text}</p>}
            </div>
          );
        })()}
        {mode === "velas" && !rows.length && (
          <div className="tchart-empty">{error ?? (p.mcPerSol ? "Cargando velas…" : "Esperando el precio actual…")}</div>
        )}
        {mode === "linea" && rows.length < 2 && (
          <div className="tchart-empty">La línea se dibuja con las mediciones guardadas (una cada 5 min con la app abierta). Usa «Velas» para ver el historial completo.</div>
        )}
      </div>
      {error && rows.length > 0 && <p className="muted small">{error} Se sigue actualizando con el precio en vivo.</p>}
      {!p.compact && <p className="muted small legend">
        Pasa el ratón por el gráfico para ver precio, market cap y cambio.{p.onOrder ? " Haz clic en un nivel para crear una orden, dibujar una línea o poner un aviso." : ""} <span className="lg lg-buy">▲ tus compras</span> <span className="lg lg-sell">▼ tus ventas</span> <span className="lg lg-entry">— tu entrada</span> <span className="lg lg-order">··· órdenes pendientes</span>{p.bigTrades?.length ? <span className="lg">● operaciones grandes de otros (más grande = más $; detalle en Flujo)</span> : null}
      </p>}
    </div>
  );
}
