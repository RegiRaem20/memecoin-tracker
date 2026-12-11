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
}

export function emptyState(now = new Date()): AppState {
  return {
    version: 1,
    tokens: {},
    history: {},
    paper: { startingSol: 2, session: 1, startedAt: now.toISOString(), nextId: 1, orders: [], fills: [] },
    lastRunAt: null,
  };
}
