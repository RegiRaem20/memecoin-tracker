export const usd = (n: number | null | undefined) =>
  n == null ? "—" : n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString("es-ES", { maximumFractionDigits: 2 })}M $` : n >= 1000 ? `${(n / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })}K $` : `${n.toLocaleString("es-ES", { maximumFractionDigits: 2 })} $`;

export const price = (n: number | null | undefined) =>
  n == null ? "—" : `${n.toLocaleString("es-ES", { maximumSignificantDigits: 4 })} $`;

export const pct = (n: number | null | undefined) =>
  n == null ? "—" : `${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;

export const ago = (iso: string | number | null | undefined) => {
  if (iso == null) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return `hace ${Math.max(1, Math.round(ms / 1000))} s`;
  const min = Math.round(ms / 60000);
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} días`;
};

export const shortAddr = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

export const VERDICT_LABEL: Record<string, string> = {
  desaprueba: "Desaprueba",
  pasa_vetos: "Pasa los vetos",
  incompleto: "Faltan datos",
};

export const PHASE_LABEL: Record<string, string> = {
  curva: "Bonding curve (New pair / Final stretch)",
  migrada: "Migrated",
  desconocida: "Fase desconocida",
};

export const PROTOCOL_LABEL: Record<string, string> = { pumpfun: "Pump.fun", bonk: "Bonk", otro: "Otro" };

export const STATUS_LABEL: Record<string, string> = { pasa: "Pasa", falla: "Falla", sin_dato: "Sin dato", no_aplica: "No aplica" };

export const TRACKING_LABEL: Record<string, string> = {
  activo: "En seguimiento automático: fotos cada 5 min las primeras 6 h, luego cada 30 min y cada hora hasta 7 días.",
  terminado: "Seguimiento terminado (7 días). Pega el contrato de nuevo para volver a seguirla.",
  muerta: "Seguimiento parado: casi sin liquidez ni volumen. Pega el contrato de nuevo para volver a seguirla.",
};

export const sol = (n: number | null | undefined, digits = 3) =>
  n == null || !Number.isFinite(n) ? "—" : `${n.toLocaleString("es-ES", { minimumFractionDigits: digits, maximumFractionDigits: digits })} SOL`;

export const signedPct = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? "—" : `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;
