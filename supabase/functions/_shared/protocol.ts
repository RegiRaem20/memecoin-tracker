import type { Phase, Protocol } from "./types.ts";

// Identificadores de DEX que usa DexScreener.
const BONDING_DEXES = new Set(["pumpfun", "launchlab"]);
const MIGRATED_DEXES = new Set(["pumpswap", "raydium", "meteora", "meteoradbc"]);

/**
 * Pump.fun crea direcciones que terminan en "pump" y LetsBonk en "bonk".
 * Si la dirección no lo dice, se usa el DEX donde cotiza.
 */
export function detectProtocol(mint: string, dexIds: string[]): Protocol {
  const m = mint.toLowerCase();
  if (m.endsWith("pump")) return "pumpfun";
  if (m.endsWith("bonk")) return "bonk";
  if (dexIds.includes("pumpfun") || dexIds.includes("pumpswap")) return "pumpfun";
  if (dexIds.includes("launchlab")) return "bonk";
  return "otro";
}

/** Fase: en bonding curve (New pair / Final stretch) o ya migrada a un DEX. */
export function detectPhase(dexIds: string[]): Phase {
  if (dexIds.some((d) => MIGRATED_DEXES.has(d))) return "migrada";
  if (dexIds.some((d) => BONDING_DEXES.has(d))) return "curva";
  return "desconocida";
}
