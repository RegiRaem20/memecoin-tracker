// Informe en texto de una moneda, para pegarlo en Claude y pedir un análisis.
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { CheckResult } from "./check";
import { daysFromHistory, mergeDays } from "./daily";
import { flowSummary, multiWallet, walletStats, type Trade } from "./trades";
import type { EntryPlan } from "./entry";
import { summarize, type Bar } from "./indicators";
import { deathMeter, OUTCOME_TEXT, outcome, type Similar } from "./library";
import type { PoolStats } from "./pool";
import type { OnchainSnapshot } from "./solana";
import type { AppState } from "./types";
import { athOf } from "./ath";
import { narrativesOf } from "./narratives";

const n = (x: number | null | undefined, d = 1) => (x == null ? "—" : x.toLocaleString("es-ES", { maximumFractionDigits: d }));
const usd = (x: number | null | undefined) => (x == null ? "—" : `${n(x, 0)} $`);

export function buildReport(s: AppState, mint: string, m: MarketData | undefined, opts: {
  check: CheckResult | null; onchain: OnchainSnapshot | null; pool: PoolStats | null; bars: Bar[]; tf: string | null; similar: Similar[]; trades?: Trade[]; plan?: EntryPlan | null;
}): string {
  const t = s.tokens[mint];
  const L: string[] = [];
  L.push(`# Informe de ${t?.symbol ?? mint} (${t?.name ?? ""})`, "");
  L.push(`Generado: ${new Date().toLocaleString("es-ES")}. Contrato: ${mint}. Par: ${t?.pairAddress ?? "—"}.`);
  L.push(`Protocolo: ${t?.protocol}. Fase: ${t?.phase}. Edad del par: ${t?.pairCreatedAt ? n((Date.now() - t.pairCreatedAt) / 3600_000) + " h" : "—"}.`, "");
  const ath = athOf(s, mint, m);
  const narr = narrativesOf(s, mint);
  if (narr.length) L.push(`Narrativa: ${narr.join(", ")}.`, "");
  L.push("## Mercado (DexScreener)");
  if (ath) L.push(`- ATH de MC: ${usd(ath.mc)} (${n(ath.fromPct)}% desde el ATH)`);
  L.push(`- Market cap: ${usd(m?.marketCapUsd)} · Precio: ${m?.priceUsd ?? "—"} $ · Liquidez: ${usd(m?.liquidityUsd)} · Volumen 24 h: ${usd(m?.volume24hUsd)}`);
  L.push(`- Cambio: 5m ${n(m?.change?.m5)}% · 1h ${n(m?.change?.h1)}% · 6h ${n(m?.change?.h6)}% · 24h ${n(m?.change?.h24)}%`);
  L.push(`- Compras/ventas 24 h: ${m?.buys24h ?? "—"}/${m?.sells24h ?? "—"} · 1 h: ${m?.extra?.buysH1 ?? "—"}/${m?.extra?.sellsH1 ?? "—"}`);
  if (opts.pool) for (const w of ["m5", "h1", "h6", "h24"] as const) {
    const x = opts.pool.tx[w];
    if (x) L.push(`- ${w}: ${x.buyers} compradores / ${x.sellers} vendedores, ${x.buys} compras / ${x.sells} ventas, volumen ${usd(opts.pool.volume[w])}`);
  }
  L.push("");
  if (opts.onchain) {
    const o = opts.onchain;
    L.push("## On-chain (RPC pública)");
    L.push(`- Mint authority: ${o.mintAuthority ? "ACTIVA" : "revocada"} · Freeze authority: ${o.freezeAuthority ? "ACTIVA" : "revocada"}${o.isToken2022 ? " · Token-2022" : ""}`);
    L.push(`- Top 10 holders (sin liquidez): ${n(o.top10Pct)}% · Mayor wallet: ${n(o.top1Pct)}%`);
    const evo = s.onchain?.[mint] ?? [];
    if (evo.length > 1) L.push(`- Evolución top 10: ${evo.map((e) => n(e.top10Pct)).join(" → ")}%`);
    L.push("");
  }
  if (opts.trades?.length) {
    const f = flowSummary(opts.trades), cl = multiWallet(opts.trades);
    L.push(`## Feed de operaciones (últimas ${opts.trades.length}, ${n(f.spanMin)} min)`);
    L.push(`- Compras ${f.buys} (${usd(f.buyUsd)}) · Ventas ${f.sells} (${usd(f.sellUsd)}) · Flujo neto ${usd(f.netUsd)} · Wallets ${f.wallets} · Ballenas ${f.whales}`);
    L.push(`- Grupos multi-wallet (mismo segundo, importe parecido): ${cl.length}`);
    const top = [...walletStats(opts.trades).values()].sort((a, b) => b.boughtUsd + b.soldUsd - a.boughtUsd - a.soldUsd).slice(0, 5);
    for (const w of top) L.push(`- Wallet ${w.wallet.slice(0, 6)}…: ${w.buys} compras ${usd(w.boughtUsd)}, ${w.sells} ventas ${usd(w.soldUsd)}`);
    L.push("");
  }
  if (opts.plan && opts.plan.zoneLow != null) {
    const p = opts.plan;
    L.push(`## Entrada sugerida por la app: ${p.title}`);
    L.push(`- Zona ${usd(p.zoneLow)}–${usd(p.zoneHigh)} · Stop ${usd(p.stop)} · Objetivos ${usd(p.target1)} / ${usd(p.target2)} · B/R ${n(p.rr)}`);
    for (const r of p.reasons) L.push(`- ${r}`);
    L.push("");
  }
  const ta = summarize(opts.bars);
  if (ta) {
    L.push(`## Análisis técnico (velas de ${opts.tf ?? "?"})`);
    L.push(`- Sesgo: ${ta.bias} (${ta.score})`);
    for (const x of ta.signals) L.push(`- ${x.name}: ${x.value} — ${x.detail}`);
    L.push(`- Soporte ${usd(ta.support)} · Resistencia ${usd(ta.resistance)} · Desde el máximo ${n(ta.fromHighPct)}% · Volatilidad por vela ${n(ta.volatilityPct)}%`);
    L.push(`- Últimos cierres (MC): ${opts.bars.slice(-20).map((b) => n(b.c / 1000, 1) + "K").join(", ")}`, "");
  }
  if (opts.check) {
    L.push(`## Chequeo de fiabilidad: ${opts.check.score}/100 (${opts.check.verdict})`);
    for (const i of opts.check.items) L.push(`- [${i.status}] ${i.rule} ${i.title}: ${i.detail}`);
    L.push("");
  }
  const days = mergeDays(daysFromHistory(s.history[mint] ?? []), s.daily?.[mint] ?? []).slice(-14);
  if (days.length) {
    L.push("## Registro diario (MC medio)");
    for (const d of days) L.push(`- ${d.day}: ${usd(d.avgMc)} (precio medio ${d.avgUsd})`);
    L.push("");
  }
  const d = deathMeter(m, s.history[mint] ?? [], s.daily?.[mint] ?? [], s.onchain?.[mint] ?? []);
  const o24 = outcome(s, mint, 24), o7 = outcome(s, mint, 168);
  L.push("## Biblioteca");
  L.push(`- Medidor de muerte: ${d.score}/100 (${d.level}). ${d.reasons.join("; ")}`);
  L.push(`- Desenlace 24 h: ${OUTCOME_TEXT[o24.result]} ${n(o24.changePct)}% · 7 días: ${OUTCOME_TEXT[o7.result]} ${n(o7.changePct)}%`);
  for (const x of opts.similar) L.push(`- Parecida (${x.score}%): ${x.symbol} — ${x.dead ? "murió" : OUTCOME_TEXT[x.outcome]} ${n(x.changePct)}%`);
  const fills = s.paper.fills.filter((f) => f.mint === mint);
  if (fills.length) {
    L.push("", "## Mis operaciones de práctica");
    for (const f of fills) L.push(`- ${f.at}: ${f.side} ${n(f.sol, 3)} SOL a MC ${usd(f.mcUsd)}`);
  }
  L.push("", "---", "Pregunta para Claude: con estos datos y las reglas de mi vault, ¿qué riesgos ves, qué patrón sigue y en qué rango de MC tendría sentido entrar o salir? No es una orden de compra: es para entrenar mi criterio.");
  return L.join("\n");
}
