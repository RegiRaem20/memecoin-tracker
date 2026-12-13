import { compact } from "./history";
import { emptyState, type AppState } from "./types";

export const KEY = "memecoin-tracker-v1";
const EXPORT_KEY = "memecoin-tracker-ultima-descarga";

/** Lo mínimo de localStorage que usamos (para poder probarlo sin navegador). */
export type KV = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const ls = (): KV | null => (typeof localStorage !== "undefined" ? localStorage : null);

/**
 * Si lo guardado no se pudo leer, la app no vuelve a escribir encima hasta que tú decidas
 * (restaurar una copia o empezar de cero). Así un fallo nunca borra tus datos.
 */
let writeBlocked = false;
export const isWriteBlocked = () => writeBlocked;
export function unblockWrites() { writeBlocked = false; }

/** Comprueba que un texto es un estado válido de esta app. Devuelve null si no lo es. */
export function parseState(raw: string): AppState | null {
  try {
    const s = JSON.parse(raw);
    if (!s || typeof s !== "object" || s.version !== 1) return null;
    if (typeof s.tokens !== "object" || !s.tokens || typeof s.history !== "object" || !s.history) return null;
    const p = s.paper;
    if (!p || !Array.isArray(p.fills) || !Array.isArray(p.orders) || typeof p.session !== "number") return null;
    return s as AppState;
  } catch {
    return null;
  }
}

export interface LoadResult {
  state: AppState;
  /** Texto guardado que no se pudo leer (para rescatarlo). null si todo fue bien. */
  damaged: string | null;
}

export function loadStateSafe(store: KV | null = ls()): LoadResult {
  let raw: string | null = null;
  try { raw = store?.getItem(KEY) ?? null; } catch { /* navegador sin acceso al almacenamiento */ }
  if (!raw) return { state: emptyState(), damaged: null };
  const s = parseState(raw);
  if (s) return { state: s, damaged: null };
  writeBlocked = true;
  return { state: emptyState(), damaged: raw };
}

export const loadState = (store: KV | null = ls()): AppState => loadStateSafe(store).state;

/** Texto que se guarda: el estado con el historial antiguo reducido. */
export function serialize(s: AppState, now = Date.now()): string {
  const history = Object.fromEntries(Object.entries(s.history).map(([k, v]) => [k, compact(v, now)]));
  return JSON.stringify({ ...s, history });
}

/** Guarda en el navegador, reduciendo el historial antiguo para no pasar del límite (~5 MB). */
export function saveState(s: AppState, store: KV | null = ls()): string | null {
  if (writeBlocked) return "No se está guardando nada hasta que decidas qué hacer con los datos que no se pudieron leer (aviso de arriba).";
  try {
    store?.setItem(KEY, serialize(s));
    return null;
  } catch {
    return "El navegador no tiene espacio para guardar más. Descarga una copia y deja de seguir monedas antiguas.";
  }
}

export function storageUsedKb(): number {
  return Math.round(((ls()?.getItem(KEY) ?? "").length * 2) / 1024);
}

export function exportState(s: AppState): string {
  return JSON.stringify(s);
}

export function importState(text: string): AppState {
  const s = parseState(text);
  if (!s) throw new Error("Ese archivo no es una copia de esta app.");
  return s;
}

/** Fecha (ms) de la última copia descargada, para recordarte que hagas otra. */
export const lastExportAt = (): number | null => {
  const v = Number(ls()?.getItem(EXPORT_KEY));
  return Number.isFinite(v) && v > 0 ? v : null;
};
export const markExported = (at = Date.now()) => ls()?.setItem(EXPORT_KEY, String(at));

/** Descarga un texto como archivo. */
export function downloadText(text: string, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
