// Cuándo toca la siguiente foto completa de una moneda (la que gasta créditos de Helius).

export const MONTHLY_CREDITS = 1_000_000;
const HOUR = 60 * 60 * 1000;

/** Minutos entre fotos según la edad del seguimiento. null = ya no se hacen fotos. */
export function snapshotIntervalMin(trackedForMs: number, hasOpenPaper: boolean): number | null {
  if (trackedForMs < 6 * HOUR) return 5;
  if (trackedForMs < 24 * HOUR) return 30;
  if (trackedForMs < 7 * 24 * HOUR) return 60;
  return hasOpenPaper ? 60 : null;
}

/**
 * Freno de gasto: si al ritmo actual el mes acabaría por encima del cupo,
 * se espacian las fotos (×2, ×3 o ×4).
 */
export function budgetFactor(creditsThisMonth: number, now: Date): number {
  const daysInMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const elapsedDays = now.getUTCDate() - 1 + (now.getUTCHours() * 60 + now.getUTCMinutes()) / 1440;
  const fraction = Math.max(elapsedDays / daysInMonth, 1 / daysInMonth);
  const projected = creditsThisMonth / fraction;
  if (creditsThisMonth >= MONTHLY_CREDITS * 0.97) return Infinity; // reserva para análisis manuales
  return Math.min(4, Math.max(1, Math.ceil(projected / MONTHLY_CREDITS)));
}

export interface TrackState {
  addedAt: string;
  lastSnapshotAt: string | null;
  hasOpenPaper: boolean;
}

export function isDue(s: TrackState, now: Date, factor: number): boolean {
  const interval = snapshotIntervalMin(now.getTime() - new Date(s.addedAt).getTime(), s.hasOpenPaper);
  if (interval === null || !Number.isFinite(factor)) return false;
  if (!s.lastSnapshotAt) return true;
  // 20 s de margen para que el cron de cada minuto no se salte una foto por segundos.
  return now.getTime() - new Date(s.lastSnapshotAt).getTime() >= interval * factor * 60_000 - 20_000;
}

/** Una moneda está muerta si casi no queda liquidez ni volumen. */
export function looksDead(liquidityUsd: number | null, volume24hUsd: number | null): boolean {
  return liquidityUsd !== null && volume24hUsd !== null && liquidityUsd < 1_000 && volume24hUsd < 1_000;
}
