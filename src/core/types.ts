import type { OrderKind, Side } from "../../supabase/functions/_shared/paper.ts";
import type { Phase, Protocol } from "../../supabase/functions/_shared/types.ts";

/** Una moneda seguida. */
export interface Token {
  mint: string;
  symbol: string | null;
  name: string | null;
  protocol: Protocol;
  phase: Phase;
  pairAddress: string | null;
  pairCreatedAt: number | null;
  addedAt: string;
  active: boolean;
  imageUrl?: string | null;
  headerUrl?: string | null;
}

/**
 * Punto del historial, en forma compacta para ocupar poco en el navegador:
 * [milisegundos, precio $, precio SOL, market cap $, liquidez $, volumen 24 h $, origen]
 * origen: 0 = medido en vivo, 1 = recuperado de velas históricas.
 */
export type Point = [number, number | null, number | null, number | null, number | null, number | null, 0 | 1];

export interface Order {
  id: number;
  session: number;
  mint: string;
  side: Side;
  kind: OrderKind;
  solAmount: number | null;
  tokenFraction: number | null;
  triggerPriceSol: number | null;
  triggerMcUsd: number | null;
  status: "abierta" | "ejecutada" | "cancelada" | "fallida";
  failReason: string | null;
  createdAt: string;
  doneAt: string | null;
}

export interface FillRec {
  id: number;
  session: number;
  orderId: number | null;
  mint: string;
  side: Side;
  tokens: number;
  sol: number;
  priceSol: number;
  feeSol: number;
  impactPct: number;
  mcUsd: number | null;
  at: string;
  recovered: boolean; // ejecutada con velas mientras la app estaba cerrada
}

export interface Paper {
  startingSol: number;
  session: number;
  startedAt: string;
  nextId: number;
  orders: Order[];
  fills: FillRec[];
}

export interface AppState {
  version: 1;
  tokens: Record<string, Token>;
  history: Record<string, Point[]>;
  paper: Paper;
  lastRunAt: string | null; // última vez que la app estuvo abierta actualizando
  /** Registro diario (precio medio de cada día) por moneda. */
  daily?: Record<string, import("./daily").DayRec[]>;
  /** Fotos on-chain (authorities y concentración de holders) por moneda, para ver su evolución. */
  onchain?: Record<string, OnchainPoint[]>;
  /** Huella de mercado al añadir cada moneda (para comparar con otras y medir su desenlace). */
  prints?: Record<string, Fingerprint>;
  /** Diario de operaciones: nota y errores de cada operación cerrada (clave = moneda|fecha de apertura). */
  journal?: Record<string, JournalEntry>;
  /** Cementerio: monedas que murieron, con su huella para avisar si una nueva se parece. */
  graves?: Record<string, import("./library").Grave>;
  /** Wallets que sigues (KOLs, gente que copias...), por dirección. */
  wallets?: Record<string, FollowedWallet>;
  /** Veces que una wallet seguida operó en tus monedas (clave = moneda). */
  walletHits?: Record<string, WalletHit[]>;
  /** Huecos de cobertura al vigilar wallets: tiempo en que pudo haber operaciones que no se vieron (por moneda). */
  walletGaps?: Record<string, WalletGap>;
  /** Listas de seguimiento (watchlists). */
  lists?: Record<string, WatchList>;
  /** Nota libre por moneda. */
  notes?: Record<string, string>;
  /** Líneas dibujadas en el gráfico (en MC USD) por moneda. */
  drawings?: Record<string, Drawing[]>;
  /** Avisos de precio. */
  alerts?: PriceAlert[];
  alertPrefs?: AlertPrefs;
  /** Chequeo rápido guardado al añadir cada moneda, para calibrar las reglas con sus desenlaces. */
  checkSnaps?: Record<string, CheckSnap>;
  /** Análisis técnicos de Claude pegados por ti, por moneda. */
  analyses?: Record<string, ClaudeAnalysis[]>;
  /** Narrativas asignadas a cada moneda. */
  narratives?: Record<string, string[]>;
}

export interface ClaudeAnalysis { id: string; at: number; mcAt: number | null; text: string }

export interface CheckSnap { at: number; score: number; verdict: string; flagged: string[]; late: boolean }

export interface Drawing { id: string; mc: number; label: string; color: string }
export interface PriceAlert { id: string; mint: string; mc: number; dir: "sube" | "baja"; createdAt: number; firedAt: number | null }
export interface AlertPrefs { sound: boolean; browser: boolean; volSpike: boolean }

export interface FollowedWallet { label: string; addedAt: number }
export interface WalletHit { wallet: string; at: number; kind: "buy" | "sell"; usd: number; tx: string }
export interface WalletGap { at: number; missedMin: number; count: number; totalMin: number }
export interface WatchList { id: string; name: string; color: string; mints: string[] }

export interface OnchainPoint { at: number; top10Pct: number; top1Pct: number; mintRevoked: boolean; freezeRevoked: boolean }
export interface Fingerprint { at: number; mc: number | null; liqPct: number | null; volLiq: number | null; ageMin: number | null; buyRatio: number | null; h1: number | null; phase: string }
export interface JournalEntry { note: string; tags: string[] }

export function emptyState(now = new Date()): AppState {
  return {
    version: 1,
    tokens: {},
    history: {},
    paper: { startingSol: 2, session: 1, startedAt: now.toISOString(), nextId: 1, orders: [], fills: [] },
    lastRunAt: null,
  };
}
