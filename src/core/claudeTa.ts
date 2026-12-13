// Análisis técnico especializado por Claude, gratis: la app prepara un prompt con todos los datos
// (velas en varias temporalidades, indicadores, niveles, flujo de órdenes y chequeo) para pegarlo en claude.ai.
import type { Candle } from "./gecko";
import { summarize, type Bar } from "./indicators";
import type { Ath } from "./ath";
import type { CheckResult } from "./check";
import type { EntryPlan } from "./entry";
import { flowSummary, multiWallet, type Trade } from "./trades";
import type { DayRec } from "./daily";
import type { FeeEstimate } from "./fees";

const k = (v: number) => (v >= 1e6 ? `${(v / 1e6).toFixed(2)}M` : `${(v / 1e3).toFixed(1)}K`);
const n1 = (v: number | null | undefined) => (v == null ? "—" : v.toLocaleString("es-ES", { maximumFractionDigits: 1 }));

export function toBars(c: Candle[], mcPerSol: number): Bar[] {
  return c.map((x) => ({ o: x.open * mcPerSol, h: x.high * mcPerSol, l: x.low * mcPerSol, c: x.close * mcPerSol, v: x.volume }));
}

/** Velas en CSV compacto (MC en miles), de la más antigua a la más reciente. */
export function csv(c: Candle[], mcPerSol: number, max: number): string {
  const rows = c.slice(-max).map((x) => {
    const d = new Date(x.at);
    const t = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    return `${t},${k(x.open * mcPerSol)},${k(x.high * mcPerSol)},${k(x.low * mcPerSol)},${k(x.close * mcPerSol)},${Math.round(x.volume ?? 0)}`;
  });
  return ["hora,apertura,max,min,cierre,vol_usd", ...rows].join("\n");
}

export interface TaInput {
  symbol: string; name: string | null; mint: string; phase: string; protocol: string; ageH: number | null;
  mcNow: number | null; liq: number | null; vol24: number | null;
  change: { m5: number | null; h1: number | null; h6: number | null; h24: number | null } | undefined;
  tf: { label: string; candles: Candle[]; max: number }[];
  mcPerSol: number;
  days: DayRec[];
  ath: Ath | null;
  check: CheckResult | null;
  plan: EntryPlan | null;
  trades: Trade[];
  fees: FeeEstimate | null;
  position: { entryMc: number | null; pnlPct: number | null } | null;
  previous: { at: number; mcAt: number | null; text: string } | null;
}

export function buildTaPrompt(x: TaInput): string {
  const L: string[] = [];
  L.push(`Actúa como un analista técnico experto en memecoins de Solana (pump.fun / PumpSwap), con mucha experiencia en price action, volumen y order flow de tokens de baja capitalización.`);
  L.push(`Haz un ANÁLISIS TÉCNICO ESPECIALIZADO de ${x.symbol} con los datos de abajo. Responde en español, directo y concreto. No es asesoramiento financiero: lo uso para practicar con paper trading.`, "");
  L.push(`# Contexto`);
  L.push(`- Token: ${x.symbol} (${x.name ?? ""}) · contrato ${x.mint} · ${x.protocol} · fase ${x.phase} · edad del par ${x.ageH == null ? "—" : `${n1(x.ageH)} h`}`);
  L.push(`- MC ahora: ${x.mcNow ? k(x.mcNow) : "—"} $ · liquidez ${x.liq ? k(x.liq) : "—"} $ · volumen 24 h ${x.vol24 ? k(x.vol24) : "—"} $`);
  L.push(`- Cambio: 5m ${n1(x.change?.m5)}% · 1h ${n1(x.change?.h1)}% · 6h ${n1(x.change?.h6)}% · 24h ${n1(x.change?.h24)}%`);
  if (x.ath) L.push(`- ATH de MC: ${k(x.ath.mc)} $ (${x.ath.fromPct != null ? `${n1(x.ath.fromPct)}% desde el ATH` : ""})`);
  if (x.fees?.feesSol != null) L.push(`- Fees estimadas: ${n1(x.fees.feesSol)} SOL frente a ~${n1(x.fees.expectedSol)} SOL esperados para su MC (regla: MC ÷ 5.500 $)`);
  if (x.position) L.push(`- Tengo posición de práctica: entrada a ${x.position.entryMc ? k(x.position.entryMc) : "—"} de MC, P&L ${n1(x.position.pnlPct)}%`);
  L.push("");
  for (const t of x.tf) {
    if (!t.candles.length) continue;
    const s = summarize(toBars(t.candles, x.mcPerSol));
    L.push(`# Velas de ${t.label} (MC en $, K = miles)`);
    if (s) {
      L.push(`Indicadores calculados por la app: sesgo ${s.bias} (${s.score}); ${s.signals.map((g) => `${g.name}: ${g.value}`).join("; ")}; soporte ${k(s.support)}, resistencia ${k(s.resistance)}, volatilidad por vela ${n1(s.volatilityPct)}%.`);
    }
    L.push("```csv", csv(t.candles, x.mcPerSol, t.max), "```", "");
  }
  if (x.days.length) {
    L.push(`# Registro diario (desde el lanzamiento)`);
    for (const d of x.days.slice(-30)) L.push(`- ${d.day}: MC medio ${d.avgMc ? k(d.avgMc) : "—"}, vol ${d.volume ? k(d.volume) : "—"} $`);
    L.push("");
  }
  if (x.trades.length) {
    const f = flowSummary(x.trades), cl = multiWallet(x.trades);
    L.push(`# Order flow (últimas ${x.trades.length} operaciones, ${n1(f.spanMin)} min)`);
    L.push(`- Compras ${f.buys} (${k(f.buyUsd)} $) · ventas ${f.sells} (${k(f.sellUsd)} $) · flujo neto ${k(Math.abs(f.netUsd))} $ ${f.netUsd >= 0 ? "comprador" : "vendedor"} · ${f.wallets} wallets · ${f.whales} operaciones de ballena · ${cl.length} grupos multi-wallet`);
    const big = [...x.trades].sort((a, b) => b.usd - a.usd).slice(0, 8);
    for (const t of big) L.push(`- ${new Date(t.at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })} ${t.kind === "buy" ? "COMPRA" : "VENTA"} ${Math.round(t.usd)} $ (wallet ${t.wallet.slice(0, 5)}…)`);
    L.push("");
  }
  if (x.check) {
    L.push(`# Chequeo de fiabilidad de la app: ${x.check.score}/100 (${x.check.verdict})`);
    for (const i of x.check.items.filter((i) => i.status === "falla" || i.status === "aviso")) L.push(`- ${i.rule} ${i.title}: ${i.detail}`);
    L.push("");
  }
  if (x.plan?.zoneLow != null) L.push(`# Entrada que sugiere la app (mecánica)`, `- Zona ${k(x.plan.zoneLow)}–${k(x.plan.zoneHigh!)} · stop ${k(x.plan.stop!)} · objetivos ${k(x.plan.target1!)} / ${k(x.plan.target2!)}. Critícala si no estás de acuerdo.`, "");
  if (x.previous) L.push(`# Tu análisis anterior (${new Date(x.previous.at).toLocaleString("es-ES")}, con MC ${x.previous.mcAt ? k(x.previous.mcAt) : "—"})`, x.previous.text.slice(0, 1500), "Di si se cumplió y qué cambia.", "");
  L.push(`# Formato de la respuesta`);
  L.push(`## Veredicto: (Alcista / Bajista / Lateral) · confianza X/10 · ¿entrar ahora, esperar o evitar?`);
  L.push(`## Estructura y tendencia por temporalidad (1 h, 15 m, 5 m)`);
  L.push(`## Niveles clave (soportes y resistencias en MC, con por qué)`);
  L.push(`## Volumen y order flow (¿acumulación, distribución, wash trading, ballenas?)`);
  L.push(`## Patrones (velas, chartismo, divergencias de RSI/MACD)`);
  L.push(`## Escenarios (alcista y bajista, con probabilidad aproximada y qué los confirma)`);
  L.push(`## Plan de trade (entrada, stop, objetivo 1 y 2, tamaño según riesgo, invalidación)`);
  L.push(`## Riesgos específicos de esta memecoin`);
  return L.join("\n");
}
