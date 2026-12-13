import { useEffect, useRef, useState } from "react";
import { ColorType, createChart, LineSeries, type IChartApi, type UTCTimestamp } from "lightweight-charts";
import { useApp } from "../core/AppContext";
import { candlesCached, type Candle, type ChartTf } from "../core/gecko";
import { normalize } from "../core/compare";
import { shortAddr } from "../lib/format";
import TokenAvatar from "../ui/TokenAvatar";

const COLORS = ["#7c5cff", "#22c55e", "#f5b942", "#38bdf8", "#f472b6", "#fb923c"];
const KEY = "memecoin-tracker-comparar";
const toChart = (ms: number) => (Math.floor(ms / 1000) - new Date(ms).getTimezoneOffset() * 60) as UTCTimestamp;
const fmtPct = (v: number) => `${v > 0 ? "+" : ""}${v.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;

export default function Compare() {
  const { state } = useApp();
  const all = Object.values(state.tokens).filter((t) => t.pairAddress);
  const [cfg, setCfg] = useState<{ mints: string[]; tf: ChartTf; mode: "tiempo" | "lanzamiento" }>(() => {
    try { return JSON.parse(localStorage.getItem(KEY) ?? ""); } catch { return { mints: all.slice(0, 3).map((t) => t.mint), tf: "15m", mode: "tiempo" }; }
  });
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(cfg)); }, [cfg]);
  const mints = cfg.mints.filter((m) => state.tokens[m]);
  const [data, setData] = useState<Record<string, Candle[]>>({});
  const [loading, setLoading] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    (async () => {
      for (const m of mints) {
        const pool = state.tokens[m]?.pairAddress;
        if (!pool) continue;
        try {
          const c = await candlesCached(pool, cfg.tf, 120_000);
          if (alive) setData((d) => ({ ...d, [`${m}:${cfg.tf}`]: c }));
        } catch { /* se queda sin curva */ }
      }
      if (alive) setLoading(false);
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mints.join(), cfg.tf]);

  const curves = normalize(mints.map((m) => ({ candles: data[`${m}:${cfg.tf}`] ?? [], createdAt: state.tokens[m]?.pairCreatedAt ?? null })), cfg.mode);

  useEffect(() => {
    if (!box.current) return;
    const launch = cfg.mode === "lanzamiento";
    const ch = createChart(box.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#9aa3b5", fontFamily: "Inter, system-ui, sans-serif", attributionLogo: true },
      grid: { vertLines: { color: "rgba(255,255,255,0.05)" }, horzLines: { color: "rgba(255,255,255,0.05)" } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false, timeVisible: true, secondsVisible: false,
        tickMarkFormatter: launch ? (t: number) => { const min = t / 60; return min < 120 ? `+${Math.round(min)} min` : `+${(min / 60).toFixed(min < 1440 ? 0 : 0)} h`; } : undefined },
      localization: { locale: "es-ES", priceFormatter: fmtPct, timeFormatter: launch ? (t: number) => `${Math.round(t / 60)} min desde el lanzamiento` : undefined },
    });
    curves.forEach((c, i) => {
      if (!c.length) return;
      const s = ch.addSeries(LineSeries, { color: COLORS[i % COLORS.length], lineWidth: 2, priceLineVisible: false, title: state.tokens[mints[i]]?.symbol ?? "" });
      const seen = new Set<number>();
      s.setData(c.map((p) => ({ time: (launch ? p.x * 60 : toChart(p.x)) as UTCTimestamp, value: p.pct })).filter((p) => (seen.has(p.time) ? false : (seen.add(p.time), true))));
    });
    ch.timeScale().fitContent();
    chart.current = ch;
    return () => { ch.remove(); chart.current = null; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(curves.map((c) => c.length + ":" + (c.at(-1)?.pct ?? 0))), cfg.mode]);

  const toggle = (m: string) => setCfg((c) => ({ ...c, mints: c.mints.includes(m) ? c.mints.filter((x) => x !== m) : [...c.mints, m].slice(-6) }));

  return (
    <>
      <div className="list-head">
        <h1>Comparar monedas</h1>
        <div className="seg">
          <button className={cfg.mode === "tiempo" ? "on" : ""} onClick={() => setCfg((c) => ({ ...c, mode: "tiempo" }))}>Mismo momento</button>
          <button className={cfg.mode === "lanzamiento" ? "on" : ""} onClick={() => setCfg((c) => ({ ...c, mode: "lanzamiento" }))}>Desde su lanzamiento</button>
        </div>
        <div className="seg">
          {(["5m", "15m", "1h"] as ChartTf[]).map((x) => <button key={x} className={cfg.tf === x ? "on" : ""} onClick={() => setCfg((c) => ({ ...c, tf: x }))}>{x}</button>)}
        </div>
      </div>
      <p className="muted small">«Mismo momento» pone todas en % desde el mismo instante. «Desde su lanzamiento» alinea cada una con la creación de su par, útil para comparar una nueva con una que ya murió. Máximo 6.</p>
      <div className="jchoices">
        {all.map((t) => (
          <button key={t.mint} className={`chip ${mints.includes(t.mint) ? "on" : ""}`} onClick={() => toggle(t.mint)}
            style={mints.includes(t.mint) ? { borderColor: COLORS[mints.indexOf(t.mint) % COLORS.length] } : undefined}>
            {t.symbol ?? shortAddr(t.mint)}{state.graves?.[t.mint] ? " ⚰" : ""}
          </button>
        ))}
      </div>
      <div className="cmp-legend">
        {mints.map((m, i) => {
          const t = state.tokens[m]; const last = curves[i]?.at(-1)?.pct;
          const peak = curves[i]?.length ? Math.max(...curves[i].map((p) => p.pct)) : null;
          return (
            <div key={m} className="cmp-item" style={{ borderColor: COLORS[i % COLORS.length] }}>
              <TokenAvatar t={t} size="sm" /> <b>{t.symbol}</b>
              <span className={last == null ? "" : last >= 0 ? "up" : "down"}>{last == null ? "—" : fmtPct(last)}</span>
              {peak != null && <span className="muted small">máx. {fmtPct(peak)}</span>}
            </div>
          );
        })}
      </div>
      <div className="tchart cmp-chart"><div className="tchart-box" ref={box} style={{ height: 480 }}>{loading && !curves.some((c) => c.length) && <div className="tchart-empty">Cargando velas…</div>}</div></div>
    </>
  );
}
