import { compact } from "./history";
import { emptyState, type AppState } from "./types";

const KEY = "memecoin-tracker-v1";

export function loadState(): AppState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return emptyState();
    const s = JSON.parse(raw) as AppState;
    return s.version === 1 ? s : emptyState();
  } catch {
    return emptyState();
  }
}

/** Guarda en el navegador, reduciendo el historial antiguo para no pasar del límite (~5 MB). */
export function saveState(s: AppState): string | null {
  const now = Date.now();
  const history = Object.fromEntries(Object.entries(s.history).map(([k, v]) => [k, compact(v, now)]));
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...s, history }));
    return null;
  } catch {
    return "El navegador no tiene espacio para guardar más. Descarga una copia y deja de seguir monedas antiguas.";
  }
}

export function storageUsedKb(): number {
  return Math.round(((localStorage.getItem(KEY) ?? "").length * 2) / 1024);
}

export function exportState(s: AppState): string {
  return JSON.stringify(s);
}

export function importState(text: string): AppState {
  const s = JSON.parse(text) as AppState;
  if (s?.version !== 1 || typeof s.tokens !== "object" || !s.paper) throw new Error("Ese archivo no es una copia de esta app.");
  return s;
}
