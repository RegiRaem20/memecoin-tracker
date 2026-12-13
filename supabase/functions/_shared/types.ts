// Tipos compartidos entre la función de análisis (Deno) y las pruebas (Node).
// Este directorio no importa paquetes externos para que funcione en ambos entornos.

export type Protocol = "pumpfun" | "bonk" | "otro";
export type Phase = "curva" | "migrada" | "desconocida";
export type RuleStatus = "pasa" | "falla" | "sin_dato" | "no_aplica";
export type Verdict = "desaprueba" | "pasa_vetos" | "incompleto";

export interface MarketData {
  pairAddress: string;
  dexId: string;
  allDexIds: string[];
  priceUsd: number | null;
  priceSol: number | null; // precio en SOL si el par cotiza contra SOL
  marketCapUsd: number | null;
  liquidityUsd: number | null;
  volume24hUsd: number | null;
  buys24h: number | null;
  sells24h: number | null;
  /** % de cambio de precio según DexScreener (5 min, 1 h, 6 h, 24 h). */
  change?: { m5: number | null; h1: number | null; h6: number | null; h24: number | null };
  /** Datos extra de DexScreener para el chequeo (volumen y operaciones de la última hora, redes, boosts). */
  extra?: {
    volumeH1: number | null;
    volumeM5: number | null;
    buysH1: number | null;
    sellsH1: number | null;
    socials: string[]; // tipos: twitter, telegram, website...
    boosts: number | null;
    imageUrl?: string | null;
    headerUrl?: string | null;
    /** Volumen y operaciones por franja (DexScreener). */
    byWindow?: Record<"m5" | "h1" | "h6" | "h24", { vol: number | null; buys: number | null; sells: number | null }>;
  };
  pairCreatedAt: number | null; // milisegundos
  name: string | null;
  symbol: string | null;
}

export interface MintInfo {
  tokenProgram: string;
  isToken2022: boolean;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  decimals: number;
  supply: number; // en unidades del token (ya dividido por decimales)
  transferFeeBps: number | null;
  riskyExtensions: string[]; // extensiones Token-2022 que permiten bloquear o quitar tokens
}

export interface RawHolder {
  owner: string;
  amount: number; // en unidades del token
}

export interface HoldersSummary {
  holderCount: number; // wallets con saldo > 0 (sin contar pools ni curvas)
  top10Pct: number | null; // % del supply en los 10 mayores holders que son wallets
  excludedAccounts: { owner: string; pct: number; reason: string }[];
  top: { owner: string; pct: number }[];
}

export interface RuleResult {
  id: string;
  name: string;
  veto: boolean;
  status: RuleStatus;
  motivo: string;
}
