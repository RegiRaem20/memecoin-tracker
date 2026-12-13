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
import { deathMeter } from "../core/library";
import { whaleThreshold } from "../core/trades";
import { useMemo } from "react";

export default function TokenPage() {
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
  const liveCheck = m ? checkToken(t, m, null, Date.now(), extras.onchain, extras.pool, extras.trades) : null;
  const plan = suggestEntry(bars.bars, q.mcUsd, liveCheck, deathMeter(m, history, state.daily?.[mint] ?? [], state.onchain?.[mint] ?? []));
  const planLevels = plan.zoneLow != null && plan.stance !== "no_entrar" ? [
    { mc: (plan.zoneLow + plan.zoneHigh!) / 2, title: "Zona entrada", color: "#a78bfa" },
    { mc: plan.stop!, title: "Stop sugerido", color: "#f87171" },
    { mc: plan.target1!, title: "Objetivo 1", color: "#4ade80" },
  ] : [];
  const supply = m?.marketCapUsd && m.priceUsd ? m.marketCapUsd / m.priceUsd : null;

  function exportReport() {
    const check = checkToken(t, m, null, Date.now(), extras.onchain, extras.pool, extras.trades);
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
        levels={planLevels}
        onBars={(b, tf) => setBars((cur) => (cur.bars.length === b.length && cur.bars.at(-1)?.c === b.at(-1)?.c && cur.tf === tf ? cur : { bars: b, tf }))}
      />

      <EntryPanel plan={plan} mint={mint} m={m} mcNow={q.mcUsd} />

      <TradesFeed mint={mint} trades={extras.trades} error={extras.tradesError} supply={supply} />

      <TaPanel bars={bars.bars} tf={bars.tf} mcNow={q.mcUsd} />

      <MarketPanel m={m} pool={extras.pool} bars={bars.bars} tf={bars.tf} days={days} mcNow={q.mcUsd} />

      <SecurityPanel oc={extras.onchain} history={state.onchain?.[mint] ?? []} error={extras.onchainError} loading={extras.loading} onReload={extras.reloadOnchain} />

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

      <CheckPanel token={t} onchain={extras.onchain} pool={extras.pool} trades={extras.trades} />

      <LibraryPanel t={t} m={m} similar={similar} />

      <DailyPanel mint={mint} />

      <PracticePanel mint={mint} />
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
