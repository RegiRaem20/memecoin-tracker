// Chequeo de fiabilidad con lo que se puede medir sin registros (DexScreener + velas de GeckoTerminal).
// Usa las reglas del vault (R01, R05, R16, R25, R27, R28, R31, R34/R35, R39, R42). Lo que necesita
// datos on-chain (authorities, holders, bundles, dev) aparece como "sin dato" y baja la cobertura.
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { Candle } from "./gecko";
import type { Token } from "./types";
import type { OnchainSnapshot } from "./solana";
import { multiWallet, type Trade } from "./trades";
import type { FeeEstimate } from "./fees";
import type { PoolStats } from "./pool";

export type CheckStatus = "pasa" | "aviso" | "falla" | "bonus" | "sin_dato";

export interface CheckItem {
  rule: string;
  title: string;
  status: CheckStatus;
  detail: string;
  /** Puntos que resta (falla/aviso) o suma (bonus). */
  points: number;
  veto?: boolean;
}

export interface CheckResult {
  score: number; // 0–100 (máx. 80 sin datos on-chain, 95 con ellos)
  verdict: "descartar" | "riesgo_alto" | "precaucion" | "aceptable";
  items: CheckItem[];
  measured: number;
  total: number;
  candlesUsed: boolean;
}

const fmtUsd = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString("es-ES", { maximumFractionDigits: 2 })}M $` : n >= 1000 ? `${(n / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })}K $` : `${Math.round(n)} $`);
const pc = (n: number) => `${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;

/** Reglas que no se pueden medir sin datos on-chain (Helius). */
const ONCHAIN: [string, string][] = [
  ["R02", "Mint authority revocada"],
  ["R03", "Freeze authority revocada"],
  ["R04", "Liquidez quemada o bloqueada"],
  ["R26", "Mínimo de 20 holders"],
  ["R36", "Top 10 holders ≤ 50%"],
  ["R37", "Dev holdings"],
  ["R10", "Tendencia del % de bundle"],
];

export function checkToken(t: Token, m: MarketData | undefined | null, candles: Candle[] | null, now = Date.now(), oc: OnchainSnapshot | null = null, pool: PoolStats | null = null, trades: Trade[] | null = null, fees: FeeEstimate | null = null): CheckResult {
  const items: CheckItem[] = [];
  const add = (x: CheckItem) => items.push(x);

  // R01 — protocolo
  add(t.protocol !== "otro"
    ? { rule: "R01", title: "Protocolo de lanzamiento", status: "pasa", detail: `Lanzada en ${t.protocol === "bonk" ? "Bonk" : "Pump.fun"}.`, points: 0 }
    : { rule: "R01", title: "Protocolo de lanzamiento", status: "falla", detail: "No se lanzó en Pump.fun ni en Bonk.", points: 100, veto: true });

  if (!m) {
    onchainItems(items, oc, null);
    return finish(items, false);
  }
  const mc = m.marketCapUsd, liq = m.liquidityUsd, vol = m.volume24hUsd;
  const x = m.extra;

  // R05 — se puede vender (aproximación: ventas reales en 24 h)
  if (m.buys24h != null && m.sells24h != null) {
    add(m.sells24h === 0 && m.buys24h >= 20
      ? { rule: "R05", title: "Se puede vender", status: "falla", detail: `${m.buys24h} compras y ninguna venta en 24 h: posible honeypot.`, points: 100, veto: true }
      : { rule: "R05", title: "Se puede vender", status: "pasa", detail: `${m.sells24h} ventas reales en 24 h.`, points: 0 });
  } else add({ rule: "R05", title: "Se puede vender", status: "sin_dato", detail: "Sin datos de operaciones.", points: 0 });

  // R16 — liquidez frente a MC
  if (liq != null && mc) {
    const r = (liq / mc) * 100;
    add(r < 5
      ? { rule: "R16", title: "Liquidez frente a MC", status: "falla", detail: `Liquidez del ${pc(r)} del MC (${fmtUsd(liq)}): muy fina, vender mueve mucho el precio.`, points: 25 }
      : r < 10
        ? { rule: "R16", title: "Liquidez frente a MC", status: "aviso", detail: `Liquidez del ${pc(r)} del MC: algo fina.`, points: 10 }
        : { rule: "R16", title: "Liquidez frente a MC", status: "pasa", detail: `Liquidez del ${pc(r)} del MC (${fmtUsd(liq)}).`, points: 0 });
  } else add({ rule: "R16", title: "Liquidez frente a MC", status: "sin_dato", detail: "DexScreener no da la liquidez de este par.", points: 0 });

  // R34/R35 — mínimos de la fase (filtros de Axiom del vault)
  if (mc != null && vol != null) {
    const migr = t.phase === "migrada";
    const minMc = migr ? 15_000 : 10_000, minVol = migr ? 25_000 : 10_000, minLiq = migr ? 8_000 : 0;
    const fails = [
      mc < minMc ? `MC ${fmtUsd(mc)} < ${fmtUsd(minMc)}` : null,
      vol < minVol ? `volumen 24 h ${fmtUsd(vol)} < ${fmtUsd(minVol)}` : null,
      minLiq && liq != null && liq < minLiq ? `liquidez ${fmtUsd(liq)} < ${fmtUsd(minLiq)}` : null,
    ].filter(Boolean);
    add(fails.length
      ? { rule: migr ? "R35" : "R34", title: "Mínimos de la fase", status: "aviso", detail: `No cumple los filtros de ${migr ? "Migrated" : "Final stretch"}: ${fails.join(", ")}.`, points: 8 * fails.length }
      : { rule: migr ? "R35" : "R34", title: "Mínimos de la fase", status: "pasa", detail: `Cumple MC, volumen${migr ? " y liquidez" : ""} mínimos de ${migr ? "Migrated" : "Final stretch"}.`, points: 0 });
  }

  // R39 — perfil midcap (informativo)
  if (mc != null) {
    add(mc >= 15_000 && mc <= 50_000
      ? { rule: "R39", title: "Perfil midcap", status: "bonus", detail: `MC de ${fmtUsd(mc)}: dentro de la franja midcap 15–50K del vault.`, points: 5 }
      : { rule: "R39", title: "Perfil midcap", status: "pasa", detail: `MC de ${fmtUsd(mc)}: fuera de la franja midcap 15–50K (solo informativo).`, points: 0 });
  }

  // R42 — volumen anómalo (aproximación a wash trading)
  if (vol != null && liq) {
    const turn = vol / liq;
    const tx = (m.buys24h ?? 0) + (m.sells24h ?? 0);
    const avgTx = tx > 0 ? vol / tx : null;
    const balanced = m.buys24h && m.sells24h ? Math.min(m.buys24h, m.sells24h) / Math.max(m.buys24h, m.sells24h) > 0.92 : false;
    if (turn > 60 || (turn > 25 && balanced)) {
      add({ rule: "R42", title: "Volumen creíble", status: "aviso", detail: `Volumen ${Math.round(turn)} veces la liquidez en 24 h${balanced ? " y compras ≈ ventas" : ""}${avgTx ? `, operación media ${fmtUsd(avgTx)}` : ""}: posible volumen inflado. Revísalo en el gráfico.`, points: 15 });
    } else add({ rule: "R42", title: "Volumen creíble", status: "pasa", detail: `Volumen ${turn.toLocaleString("es-ES", { maximumFractionDigits: 1 })} veces la liquidez en 24 h: nada raro a simple vista.`, points: 0 });
  }

  // R27 — volumen muerto
  if (x?.volumeH1 != null && mc) {
    const r = (x.volumeH1 / mc) * 100;
    add(r < 0.5
      ? { rule: "R27", title: "Sigue viva", status: "falla", detail: `Solo ${fmtUsd(x.volumeH1)} de volumen en la última hora (${pc(r)} del MC): el movimiento ha perdido vida.`, points: 20 }
      : r < 2
        ? { rule: "R27", title: "Sigue viva", status: "aviso", detail: `Volumen de la última hora bajo: ${fmtUsd(x.volumeH1)} (${pc(r)} del MC).`, points: 8 }
        : { rule: "R27", title: "Sigue viva", status: "pasa", detail: `${fmtUsd(x.volumeH1)} de volumen en la última hora.`, points: 0 });
  }

  // R31 — precio sin volumen
  const h1 = m.change?.h1;
  if (h1 != null && x?.volumeH1 != null && liq) {
    add(h1 > 30 && x.volumeH1 < liq * 0.5
      ? { rule: "R31", title: "Subida con volumen", status: "aviso", detail: `Sube ${pc(h1)} en 1 h con poco volumen (${fmtUsd(x.volumeH1)}): posible fake out.`, points: 12 }
      : { rule: "R31", title: "Subida con volumen", status: "pasa", detail: h1 > 30 ? `Sube ${pc(h1)} en 1 h con volumen que lo acompaña.` : "Sin subida fuerte sin volumen en la última hora.", points: 0 });
  }

  // Presión compradora en la última hora (informativo, R22/R47 aproximado)
  if (x?.buysH1 != null && x?.sellsH1 != null && x.buysH1 + x.sellsH1 >= 10) {
    const r = x.buysH1 / Math.max(1, x.sellsH1);
    add(r < 0.5
      ? { rule: "—", title: "Presión de venta (1 h)", status: "aviso", detail: `${x.sellsH1} ventas frente a ${x.buysH1} compras en la última hora: están descargando.`, points: 8 }
      : { rule: "—", title: "Presión de venta (1 h)", status: "pasa", detail: `${x.buysH1} compras y ${x.sellsH1} ventas en la última hora.`, points: 0 });
  }

  // R28 — saltos verticales extremos (con velas)
  if (candles && candles.length >= 5) {
    const recent = candles.filter((c) => c.at >= now - 6 * 3600_000);
    let maxUp = 0, maxDown = 0;
    for (const c of recent) {
      maxUp = Math.max(maxUp, (c.high - c.open) / c.open);
      maxDown = Math.max(maxDown, (c.open - c.low) / c.open);
    }
    const parts = [maxUp > 0.6 ? `una vela sube ${pc(maxUp * 100)}` : null, maxDown > 0.3 ? `una vela cae ${pc(maxDown * 100)}` : null].filter(Boolean);
    add(parts.length
      ? { rule: "R28", title: "Sin saltos verticales", status: "falla", detail: `En las últimas 6 h ${parts.join(" y ")} en 5 min: manipulación o descarga.`, points: 18 }
      : { rule: "R28", title: "Sin saltos verticales", status: "pasa", detail: `Ninguna vela de 5 min sube más del 60% ni cae más del 30% (últimas 6 h).`, points: 0 });
  } else add({ rule: "R28", title: "Sin saltos verticales", status: "sin_dato", detail: "Pulsa «Checkear» en la ficha para analizar las velas.", points: 0 });

  // R25 — redes visibles
  if (x) {
    const s = x.socials;
    add(s.includes("twitter") || s.includes("telegram")
      ? { rule: "R25", title: "Redes visibles", status: "bonus", detail: `Tiene ${[...new Set(s)].join(", ")} enlazados en DexScreener.`, points: 5 }
      : { rule: "R25", title: "Redes visibles", status: "aviso", detail: "Sin Twitter ni Telegram enlazados en DexScreener.", points: 5 });
    if (x.boosts) add({ rule: "—", title: "Promoción pagada", status: "aviso", detail: `Tiene ${x.boosts} boosts pagados en DexScreener: el bombo puede ser comprado.`, points: 3 });
  }

  // Compradores frente a vendedores (GeckoTerminal)
  const p1 = pool?.tx.h1;
  if (p1 && p1.buyers + p1.sellers >= 10) {
    const r = p1.buyers / Math.max(1, p1.sellers);
    add(r < 0.6
      ? { rule: "—", title: "Compradores frente a vendedores (1 h)", status: "aviso", detail: `${p1.sellers} wallets vendiendo y solo ${p1.buyers} comprando en la última hora.`, points: 8 }
      : { rule: "—", title: "Compradores frente a vendedores (1 h)", status: "pasa", detail: `${p1.buyers} wallets comprando y ${p1.sellers} vendiendo en la última hora.`, points: 0 });
    const tx = p1.buys + p1.sells, traders = p1.buyers + p1.sellers;
    if (traders > 0 && tx / traders > 8) add({ rule: "R42", title: "Operaciones por wallet", status: "aviso", detail: `${(tx / traders).toLocaleString("es-ES", { maximumFractionDigits: 1 })} operaciones por wallet en 1 h: pocas wallets generan mucho volumen (posible wash trading).`, points: 10 });
  }

  if (trades && trades.length >= 30) {
    const cl = multiWallet(trades);
    add(cl.length >= 3
      ? { rule: "MW", title: "Sin compras multi-wallet", status: "aviso", detail: `${cl.length} veces varias wallets compraron casi lo mismo en el mismo segundo (patrón de una sola persona con varias wallets).`, points: 12 }
      : cl.length
        ? { rule: "MW", title: "Sin compras multi-wallet", status: "aviso", detail: `${cl.length} ${cl.length === 1 ? "grupo" : "grupos"} de wallets comprando casi lo mismo en el mismo segundo.`, points: 5 }
        : { rule: "MW", title: "Sin compras multi-wallet", status: "pasa", detail: `Ningún grupo sospechoso en las últimas ${trades.length} operaciones.`, points: 0 });
  }

  if (fees?.ratio != null && fees.feesSol != null && fees.expectedSol != null) {
    const d = `Estimadas ${fees.feesSol.toLocaleString("es-ES", { maximumFractionDigits: 1 })} SOL (volumen × ${fees.rateLabel}, sin priority fees) frente a ~${fees.expectedSol.toLocaleString("es-ES", { maximumFractionDigits: 1 })} SOL esperados para este MC.`;
    add(fees.verdict === "muy_bajas"
      ? { rule: "R08", title: "Fees acordes al MC", status: "aviso", detail: `${d} Muy por debajo: posible gráfico inflado.`, points: 12 }
      : fees.verdict === "bajas"
        ? { rule: "R08", title: "Fees acordes al MC", status: "aviso", detail: `${d} Algo bajas.`, points: 5 }
        : { rule: "R08", title: "Fees acordes al MC", status: "pasa", detail: d, points: 0 });
  }

  onchainItems(items, oc, m);
  return finish(items, !!candles);
}

function onchainItems(items: CheckItem[], oc: OnchainSnapshot | null, m: MarketData | null | undefined) {
  const add = (x: CheckItem) => items.push(x);
  const pumpswap = m?.allDexIds.includes("pumpswap") ?? false;
  if (!oc) {
    for (const [rule, title] of ONCHAIN) add({ rule, title, status: "sin_dato", detail: "Pulsa «Checkear» en la ficha: se lee de la blockchain (RPC pública).", points: 0 });
    return;
  }
  add(oc.mintAuthority
    ? { rule: "R02", title: "Mint authority revocada", status: "falla", detail: "El creador aún puede emitir más tokens.", points: 100, veto: true }
    : { rule: "R02", title: "Mint authority revocada", status: "pasa", detail: "Nadie puede crear más tokens.", points: 0 });
  add(oc.freezeAuthority
    ? { rule: "R03", title: "Freeze authority revocada", status: "falla", detail: "El creador puede congelar tu saldo (no podrías vender).", points: 100, veto: true }
    : { rule: "R03", title: "Freeze authority revocada", status: "pasa", detail: "Nadie puede congelar cuentas.", points: 0 });
  add(pumpswap
    ? { rule: "R04", title: "Liquidez quemada o bloqueada", status: "pasa", detail: "Migrada a PumpSwap: la liquidez de la migración se quema por diseño.", points: 0 }
    : { rule: "R04", title: "Liquidez quemada o bloqueada", status: "sin_dato", detail: m?.allDexIds.some((d) => d.includes("pump")) ? "Aún en la curva: no hay LP que quemar." : "No se puede comprobar en este DEX sin registro.", points: 0 });
  add(oc.top10Pct > 50
    ? { rule: "R36", title: "Top 10 holders ≤ 50%", status: "falla", detail: `Los 10 mayores holders (sin la liquidez) tienen el ${pc(oc.top10Pct)} del supply.`, points: oc.top10Pct > 80 ? 35 : 20 }
    : oc.top10Pct > 30
      ? { rule: "R36", title: "Top 10 holders ≤ 50%", status: "aviso", detail: `Top 10 con el ${pc(oc.top10Pct)} del supply: concentración media.`, points: 6 }
      : { rule: "R36", title: "Top 10 holders ≤ 50%", status: "pasa", detail: `Top 10 con el ${pc(oc.top10Pct)} del supply.`, points: 0 });
  add(oc.top1Pct > 5
    ? { rule: "R48", title: "Ningún holder > 3–5%", status: "aviso", detail: `La mayor wallet tiene el ${pc(oc.top1Pct)} del supply.`, points: oc.top1Pct > 10 ? 15 : 8 }
    : { rule: "R48", title: "Ningún holder > 3–5%", status: "pasa", detail: `La mayor wallet tiene el ${pc(oc.top1Pct)}.`, points: 0 });
  add({ rule: "R37", title: "Dev holdings", status: "sin_dato", detail: "Saber qué wallet es la del dev necesita un indexador de pago.", points: 0 });
  add({ rule: "R10", title: "Bundles", status: "sin_dato", detail: "Detectar bundles necesita el historial de transacciones del lanzamiento.", points: 0 });
}

function finish(items: CheckItem[], candlesUsed: boolean): CheckResult {
  const veto = items.some((i) => i.veto && i.status === "falla");
  const minus = items.filter((i) => i.status === "falla" || i.status === "aviso").reduce((a, i) => a + i.points, 0);
  const plus = items.filter((i) => i.status === "bonus").reduce((a, i) => a + i.points, 0);
  // Sin datos on-chain no damos más de 80; con authorities y holders, hasta 95 (dev y bundles siguen sin medirse).
  const hasOnchain = items.some((i) => i.rule === "R02" && i.status !== "sin_dato");
  const cap = hasOnchain ? 95 : 80;
  const score = veto ? 0 : Math.max(0, Math.min(cap, Math.round(100 - minus + plus)));
  const measured = items.filter((i) => i.status !== "sin_dato").length;
  return {
    score,
    verdict: veto ? "descartar" : score < 45 ? "riesgo_alto" : score < 65 ? "precaucion" : "aceptable",
    items,
    measured,
    total: items.length,
    candlesUsed,
  };
}

export const VERDICT_TEXT: Record<CheckResult["verdict"], string> = {
  descartar: "Descartar",
  riesgo_alto: "Riesgo alto",
  precaucion: "Precaución",
  aceptable: "Aceptable",
};
