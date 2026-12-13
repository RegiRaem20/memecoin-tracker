// Fees pagadas frente a MC (regla R08 del vault: se esperan ≈ MC ÷ 5.000–6.000 $ en SOL).
// Sin indexador de pago no hay "global fees" reales: se estiman con el volumen y la comisión del DEX.
// Es una cota baja: no incluye priority fees ni propinas, que en Axiom/GMGN sí cuentan.
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import type { DayRec } from "./daily";

export function feeRate(m: MarketData): { rate: number; label: string } {
  const ids = m.allDexIds;
  if (m.dexId === "pumpswap" || ids.includes("pumpswap")) return { rate: 0.003, label: "PumpSwap 0,30%" };
  if (m.dexId === "pumpfun" || ids.includes("pumpfun")) return { rate: 0.0125, label: "curva de pump.fun 1,25%" };
  if (m.dexId.includes("raydium")) return { rate: 0.0025, label: "Raydium 0,25%" };
  if (m.dexId.includes("meteora")) return { rate: 0.004, label: "Meteora ~0,40%" };
  return { rate: 0.003, label: `${m.dexId} ~0,30%` };
}

export interface FeeEstimate {
  volumeUsd: number;
  feesUsd: number;
  feesSol: number | null;
  expectedSol: number | null; // MC ÷ 5.500 $
  ratio: number | null;       // fees estimadas ÷ esperadas
  rateLabel: string;
  verdict: "ok" | "bajas" | "muy_bajas" | null;
}

export function estimateFees(m: MarketData | undefined, days: DayRec[], usdPerSol: number | null): FeeEstimate | null {
  if (!m) return null;
  const fromDays = days.reduce((a, d) => a + (d.volume ?? 0), 0);
  const volumeUsd = Math.max(fromDays, m.volume24hUsd ?? 0);
  if (!volumeUsd) return null;
  const { rate, label } = feeRate(m);
  const feesUsd = volumeUsd * rate;
  const feesSol = usdPerSol ? feesUsd / usdPerSol : null;
  const expectedSol = m.marketCapUsd ? m.marketCapUsd / 5500 : null;
  const ratio = feesSol != null && expectedSol ? feesSol / expectedSol : null;
  return { volumeUsd, feesUsd, feesSol, expectedSol, ratio, rateLabel: label, verdict: ratio == null ? null : ratio < 0.35 ? "muy_bajas" : ratio < 0.7 ? "bajas" : "ok" };
}
