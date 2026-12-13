import { useParams, useNavigate } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { buy, currentFills, openOrders, paperPortfolio, sell } from "../core/engine";
import { entryInfo, livePnl, quote } from "../core/live";
import { ago, PHASE_LABEL, price, PROTOCOL_LABEL, shortAddr, usd } from "../lib/format";
import { AnimatedNumber, ChangePill } from "../ui/Animated";
import PositionCard from "../ui/PositionCard";
import TradeChart from "../ui/TradeChart";
import TaPanel from "../ui/TaPanel";
import DailyPanel from "../ui/DailyPanel";
import TokenAvatar from "../ui/TokenAvatar";
import { useState } from "react";
import type { Bar } from "../core/indicators";
import type { ChartTf } from "../core/gecko";
import PracticePanel from "./PracticePanel";
import CheckPanel from "../ui/CheckPanel";
import SecurityPanel from "../ui/SecurityPanel";
import MarketPanel from "../ui/MarketPanel";
import LibraryPanel, { GraveWarning } from "../ui/LibraryPanel";
import { useExtras } from "../core/useExtras";
import { findSimilar, fingerprint } from "../core/library";
import { buildReport } from "../core/report";
import { checkToken } from "../core/check";
import { daysFromHistory, mergeDays } from "../core/daily";
import TradesFeed from "../ui/TradesFeed";
import { ListPicker } from "../ui/Lists";
import EntryPanel from "../ui/EntryPanel";
import { suggestEntry } from "../core/entry";
import { estimateFees } from "../core/fees";
import { athOf } from "../core/ath";
import ClaudePanel from "../ui/ClaudePanel";
import NarrativeChips from "../ui/NarrativeChips";
import { deathMeter } from "../core/library";
import { whaleThreshold } from "../core/trades";
import { useMemo } from "react";

type Tab = "operar" | "flujo" | "analisis" | "seguridad" | "historia";
const TABS: [Tab, string][] = [["operar", "Entrada y práctica"], ["flujo", "Flujo"], ["analisis", "Análisis"], ["seguridad", "Seguridad"], ["historia", "Historia"]];
const TAB_KEY = "memecoin-tracker-pestana-ficha";

export default function TokenPage() {
  const [tab, setTab] = useState<Tab>(() => (TABS.some(([k]) => k === localStorage.getItem(TAB_KEY)) ? localStorage.getItem(TAB_KEY) as Tab : "operar"));
  const pickTab = (k: Tab) => { setTab(k); localStorage.setItem(TAB_KEY, k); };
  const { mint = "" } = useParams();
  const { state, markets, lastRefresh, update, getState } = useApp();
  const navigate = useNavigate();
  const [bars, setBars] = useState<{ bars: Bar[]; tf: ChartTf | null }>({ bars: [], tf: null });
  const t = state.tokens[mint];
  const extras = useExtras(t);
  const [copied, setCopied] = useState(false);
  const bigTrades = useMemo(() => {
    const th = whaleThreshold(extras.trades);
    return extras.trades.filter((x) => x.usd >= th).slice(0, 80);
  }, [extras.trades]);
  if (!t) return <p className="muted">No sigues esta moneda. Pega su contrato en la página de inicio.</p>;
  const m = markets.get(mint);
  const history = state.history[mint] ?? [];
  const q = quote(state, mint, m);
  const fills = currentFills(state).filter((f) => f.mint === mint);
  const orders = openOrders(state, mint);
  const pos = paperPortfolio(state).positions.find((x) => x.mint === mint);
  const pnl = pos ? livePnl(pos, q) : null;
  const entry = pnl ? entryInfo(fills, mint) : null;
  const buys = m?.buys24h ?? null, sells = m?.sells24h ?? null;
  const print = state.prints?.[mint] ?? (m ? fingerprint(t, m) : null);
  const similar = print ? findSimilar(state, mint, print, state.graves ?? {}) : [];
  const days = mergeDays(daysFromHistory(history), state.daily?.[mint] ?? []);
  const fees = estimateFees(m, days, q.usdPerSol);
  const ath = athOf(state, mint, m, bars.bars.length ? [{ mc: Math.max(...bars.bars.map((b) => b.h)), at: Date.now() }] : []);
  const liveCheck = m ? checkToken(t, m, null, Date.now(), extras.onchain, extras.pool, extras.trades, fees) : null;
  const plan = suggestEntry(bars.bars, q.mcUsd, liveCheck, deathMeter(m, history, state.daily?.[mint] ?? [], state.onchain?.[mint] ?? []));
  const planLevels = plan.zoneLow != null && plan.stance !== "no_entrar" ? [
    { mc: (plan.zoneLow + plan.zoneHigh!) / 2, title: "Zona entrada", color: "#a78bfa" },
    { mc: plan.stop!, title: "Stop sugerido", color: "#f87171" },
    { mc: plan.target1!, title: "Objetivo 1", color: "#4ade80" },
  ] : [];
  const drawings = state.drawings?.[mint] ?? [];
  const myAlerts = (state.alerts ?? []).filter((a) => a.mint === mint);
  const allLevels = [
    ...planLevels,
    ...drawings.map((d) => ({ mc: d.mc, title: d.label, color: d.color })),
    ...myAlerts.filter((a) => !a.firedAt).map((a) => ({ mc: a.mc, title: `🔔 ${a.dir === "sube" ? "si sube" : "si baja"}`, color: "#fbbf24" })),
  ];
  const DRAW_COLORS = ["#e879f9", "#38bdf8", "#fb923c", "#a3e635", "#f472b6"];
  const addDrawing = (mc: number, label: string) => update((s) => {
    const list = s.drawings?.[mint] ?? [];
    return { ...s, drawings: { ...(s.drawings ?? {}), [mint]: [...list, { id: `d${Date.now().toString(36)}`, mc: Math.round(mc), label, color: DRAW_COLORS[list.length % DRAW_COLORS.length] }] } };
  });
  const removeDrawing = (id: string) => update((s) => ({ ...s, drawings: { ...(s.drawings ?? {}), [mint]: (s.drawings?.[mint] ?? []).filter((d) => d.id !== id) } }));
  const addAlert = (mc: number) => update((s) => ({ ...s, alerts: [...(s.alerts ?? []), { id: `a${Date.now().toString(36)}`, mint, mc: Math.round(mc), dir: (q.mcUsd ?? 0) < mc ? "sube" : "baja", createdAt: Date.now(), firedAt: null }] }));
  const removeAlert = (id: string) => update((s) => ({ ...s, alerts: (s.alerts ?? []).filter((a) => a.id !== id) }));
  const supply = m?.marketCapUsd && m.priceUsd ? m.marketCapUsd / m.priceUsd : null;

  function exportReport() {
    const check = checkToken(t, m, null, Date.now(), extras.onchain, extras.pool, extras.trades, fees);
    const text = buildReport(state, mint, m, { check, onchain: extras.onchain, pool: extras.pool, bars: bars.bars, tf: bars.tf, similar, trades: extras.trades, plan });
    navigator.clipboard?.writeText(text).catch(() => undefined);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
    a.download = `informe-${t.symbol ?? mint.slice(0, 6)}-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    setCopied(true);
    setTimeout(() => setCopied(false), 4000);
  }
  const buyShare = buys != null && sells != null && buys + sells > 0 ? (buys / (buys + sells)) * 100 : null;

  function chartOrder(o: { side: "compra" | "venta"; kind: "limite" | "stop"; mc: number; sol?: number; fraction?: number }): string | null {
    try {
      const mc = Math.round(o.mc);
      const next = o.side === "compra"
        ? buy(getState(), mint, o.sol ?? 0, "limite", mc, m ?? null, new Date())
        : sell(getState(), mint, Math.min(1, Math.max(0, o.fraction ?? 0)), o.kind, mc, m ?? null, new Date());
      update(() => next);
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  function toggle() {
    update((s) => ({ ...s, tokens: { ...s.tokens, [mint]: { ...t, active: !t.active } } }));
  }
  function remove() {
    if (!confirm("¿Borrar esta moneda y su historial de este navegador? Las operaciones de práctica se conservan.")) return;
    update((s) => {
      const tokens = { ...s.tokens };
      const history = { ...s.history };
      delete tokens[mint];
      delete history[mint];
      return { ...s, tokens, history };
    });
    navigate("/");
  }

  return (
    <>
      <div className="hero" style={t.headerUrl ? { ["--banner" as string]: `url("${t.headerUrl}")` } : undefined}>
        <div className={`hero-bg ${t.headerUrl ? "has" : ""}`} />
        <div className="hero-left">
          <TokenAvatar t={t} size="lg" />
          <div>
            <h1>{t.symbol ?? shortAddr(mint)} <span className="muted">{t.name}</span></h1>
            <p className="muted small mono">
              {shortAddr(mint)} <button className="link" onClick={() => navigator.clipboard?.writeText(mint)} title="Copiar contrato">copiar</button> ·{" "}
              <a href={`https://dexscreener.com/solana/${t.pairAddress ?? mint}`} target="_blank" rel="noreferrer">DexScreener</a> ·{" "}
              <span className="tag">{PROTOCOL_LABEL[t.protocol]}</span> <span className="tag">{PHASE_LABEL[t.phase]}</span>
            </p>
            <NarrativeChips mint={mint} />
            <div className="links">
              {t.protocol === "pumpfun" && <a className="lnk pump" href={`https://pump.fun/coin/${mint}`} target="_blank" rel="noreferrer">pump.fun · comentarios</a>}
              {t.protocol === "bonk" && <a className="lnk pump" href={`https://letsbonk.fun/token/${mint}`} target="_blank" rel="noreferrer">letsbonk.fun</a>}
              <a className="lnk x" href={`https://x.com/search?q=${encodeURIComponent(mint)}&f=live`} target="_blank" rel="noreferrer">Callouts en X (contrato)</a>
              {t.symbol && <a className="lnk x" href={`https://x.com/search?q=${encodeURIComponent("$" + t.symbol)}&f=live`} target="_blank" rel="noreferrer">${t.symbol} en X</a>}
              <a className="lnk" href={`https://solscan.io/token/${mint}`} target="_blank" rel="noreferrer">Solscan</a>
              <a className="lnk" href={`https://gmgn.ai/sol/token/${mint}`} target="_blank" rel="noreferrer">GMGN</a>
            </div>
          </div>
        </div>
        <div className="actions">
          <ListPicker mint={mint} />
          <button onClick={exportReport} title="Copia el informe y lo descarga en .md para pegarlo en Claude">{copied ? "¡Copiado! Pégalo en Claude" : "Informe para Claude"}</button>
          <button className="secondary" onClick={toggle}>{t.active ? "Parar seguimiento" : "Reanudar seguimiento"}</button>
          <button className="secondary" onClick={remove}>Borrar</button>
        </div>
      </div>

      <GraveWarning similar={similar} />
      {state.notes?.[mint] && <p className="token-note">📝 {state.notes[mint]}</p>}

      <div className="ticker">
        <div>
          <span className="eyebrow">Market cap</span>
          <AnimatedNumber value={q.mcUsd} format={usd} className="ticker-big" />
        </div>
        <div>
          <span className="eyebrow">Precio</span>
          <AnimatedNumber value={q.priceUsd} format={price} className="ticker-mid" />
        </div>
        {ath && (
          <div className="ath-box">
            <span className="eyebrow">ATH (máximo histórico)</span>
            <span className="ticker-mid">{usd(ath.mc)}</span>
            <span className="ath-sub">
              {ath.fromPct != null && ath.fromPct > -1 ? <b className="up">🔥 En máximos</b> : <><b className="down">{ath.fromPct?.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%</b> · {ath.x?.toLocaleString("es-ES", { maximumFractionDigits: 1 })}x para volver</>}
              {ath.at && ath.fromPct != null && ath.fromPct <= -1 ? ` · ${new Date(ath.at).toLocaleDateString("es-ES", { day: "2-digit", month: "short" })}` : ""}
            </span>
          </div>
        )}
        <div className="pills">
          <ChangePill label="5m" value={m?.change?.m5} />
          <ChangePill label="1h" value={m?.change?.h1} />
          <ChangePill label="6h" value={m?.change?.h6} />
          <ChangePill label="24h" value={m?.change?.h24} />
        </div>
      </div>

      {pnl && <PositionCard pnl={pnl} mcNow={q.mcUsd} entry={entry} />}

      <TradeChart
        pool={t.pairAddress}
        history={history}
        market={m}
        lastRefresh={lastRefresh}
        fills={fills}
        orders={orders}
        entryMc={entry?.avgMc ?? pnl?.entryMc ?? null}
        mcPerSol={q.mcPerSol}
        usdPerSol={q.usdPerSol}
        bigTrades={bigTrades}
        onOrder={chartOrder}
        levels={allLevels}
        onDraw={addDrawing}
        onAlert={addAlert}
        onBars={(b, tf) => setBars((cur) => (cur.bars.length === b.length && cur.bars.at(-1)?.c === b.at(-1)?.c && cur.tf === tf ? cur : { bars: b, tf }))}
      />

      {(drawings.length > 0 || myAlerts.length > 0) && (
        <div className="levels-list">
          <span className="muted small">Tus líneas y avisos:</span>
          {drawings.map((d) => <span key={d.id} className="lvchip"><i style={{ background: d.color }} />{d.label} · {usd(d.mc)}<button onClick={() => removeDrawing(d.id)} title="Borrar">✕</button></span>)}
          {myAlerts.map((a) => <span key={a.id} className={`lvchip ${a.firedAt ? "fired" : ""}`}>🔔 {a.dir === "sube" ? "si sube a" : "si baja a"} {usd(a.mc)}{a.firedAt ? " · cumplido" : ""}<button onClick={() => removeAlert(a.id)} title="Borrar">✕</button></span>)}
        </div>
      )}

      <div className="tabs" role="tablist" aria-label="Secciones de la ficha">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" id={`tab-${k}`} aria-selected={tab === k} aria-controls={`panel-${k}`} className={tab === k ? "on" : ""} onClick={() => pickTab(k)}>
            {label}
            {k === "seguridad" && liveCheck?.verdict === "descartar" && <i className="tab-dot bad" title="El chequeo encontró vetos" />}
            {k === "flujo" && extras.trades.length > 0 && <span className="tab-count">{extras.trades.length}</span>}
          </button>
        ))}
      </div>

      {/* Los paneles ocultos siguen montados para no perder lo que van acumulando (feed, velas…). */}
      <div role="tabpanel" id="panel-operar" aria-labelledby="tab-operar" hidden={tab !== "operar"}>
          <EntryPanel plan={plan} mint={mint} m={m} mcNow={q.mcUsd} />
          <PracticePanel mint={mint} />
      </div>
      <div role="tabpanel" id="panel-flujo" aria-labelledby="tab-flujo" hidden={tab !== "flujo"}>
          <TradesFeed mint={mint} trades={extras.trades} error={extras.tradesError} supply={supply} />
          <MarketPanel m={m} pool={extras.pool} bars={bars.bars} tf={bars.tf} days={days} mcNow={q.mcUsd} fees={fees} />
          <section className="grid">
            <Stat label="Liquidez" value={<AnimatedNumber value={q.liquidityUsd} format={usd} />} />
            <Stat label="Volumen 24 h" value={<AnimatedNumber value={m?.volume24hUsd ?? null} format={usd} />} />
            <Stat label="Compras / ventas 24 h" value={
              <>
                <span className="up">{buys ?? "—"}</span> / <span className="down">{sells ?? "—"}</span>
                {buyShare != null && <div className="bsbar"><i style={{ width: `${buyShare}%` }} /></div>}
              </>
            } />
            <Stat label="Liquidez / MC" value={q.liquidityUsd && q.mcUsd ? `${((q.liquidityUsd / q.mcUsd) * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })}%` : "—"} />
            <Stat label="Edad del par" value={ago(t.pairCreatedAt)} />
          </section>
      </div>
      <div role="tabpanel" id="panel-analisis" aria-labelledby="tab-analisis" hidden={tab !== "analisis"}>
          <TaPanel bars={bars.bars} tf={bars.tf} mcNow={q.mcUsd} />
          {q.mcPerSol && (
            <ClaudePanel mint={mint} pool={t.pairAddress} base={{
              symbol: t.symbol ?? shortAddr(mint), name: t.name, mint, phase: PHASE_LABEL[t.phase], protocol: PROTOCOL_LABEL[t.protocol],
              ageH: t.pairCreatedAt ? (Date.now() - t.pairCreatedAt) / 3600_000 : null,
              mcNow: q.mcUsd, liq: q.liquidityUsd, vol24: m?.volume24hUsd ?? null, change: m?.change, mcPerSol: q.mcPerSol,
              days, ath, check: liveCheck, plan, trades: extras.trades, fees,
              position: pnl ? { entryMc: entry?.avgMc ?? pnl.entryMc ?? null, pnlPct: pnl.pnlPct ?? null } : null,
            }} />
          )}
      </div>
      <div role="tabpanel" id="panel-seguridad" aria-labelledby="tab-seguridad" hidden={tab !== "seguridad"}>
          <SecurityPanel oc={extras.onchain} history={state.onchain?.[mint] ?? []} error={extras.onchainError} loading={extras.loading} onReload={extras.reloadOnchain} />
          <CheckPanel token={t} onchain={extras.onchain} pool={extras.pool} trades={extras.trades} fees={fees} />
      </div>
      <div role="tabpanel" id="panel-historia" aria-labelledby="tab-historia" hidden={tab !== "historia"}>
          <LibraryPanel t={t} m={m} similar={similar} />
          <DailyPanel mint={mint} />
      </div>
    </>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
