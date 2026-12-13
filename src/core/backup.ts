// Copias automáticas dentro del navegador (IndexedDB, aparte de los datos principales).
// Si los datos principales se dañan o los borras sin querer, puedes volver a una de estas copias.

export interface BackupMeta { at: number; kb: number; tokens: number; reason: "auto" | "rescate" | "antes-de-restaurar" }
interface BackupRow extends BackupMeta { json: string }

const DB = "memecoin-tracker";
const STORE = "copias";
export const BACKUP_EVERY_MS = 60 * 60_000; // una copia por hora como mucho
const KEEP_RECENT = 24; // las últimas 24 copias automáticas…
const KEEP_DAYS = 14; // …y una por día de las dos últimas semanas

/**
 * Qué copias automáticas conservar: las más recientes y la última de cada día.
 * Las de rescate y las de antes de restaurar no se borran nunca solas.
 */
export function backupsToDelete(list: BackupMeta[], now = Date.now()): number[] {
  const auto = list.filter((b) => b.reason === "auto").sort((a, b) => b.at - a.at);
  const keep = new Set(auto.slice(0, KEEP_RECENT).map((b) => b.at));
  const seenDay = new Set<string>();
  for (const b of auto) {
    if (now - b.at > KEEP_DAYS * 86_400_000) continue;
    const day = new Date(b.at).toISOString().slice(0, 10);
    if (!seenDay.has(day)) { seenDay.add(day); keep.add(b.at); }
  }
  return auto.filter((b) => !keep.has(b.at)).map((b) => b.at);
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("Este navegador no permite copias automáticas."));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "at" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then((db) => new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req ? req.result : undefined); };
    t.onerror = () => { db.close(); reject(t.error); };
  }));
}

export async function listBackups(): Promise<BackupMeta[]> {
  const rows = (await tx<BackupRow[]>("readonly", (s) => s.getAll() as IDBRequest<BackupRow[]>)) ?? [];
  return rows.map(({ at, kb, tokens, reason }) => ({ at, kb, tokens, reason })).sort((a, b) => b.at - a.at);
}

export async function getBackup(at: number): Promise<string | null> {
  const row = await tx<BackupRow>("readonly", (s) => s.get(at) as IDBRequest<BackupRow>);
  return row?.json ?? null;
}

export async function saveBackup(json: string, reason: BackupMeta["reason"], tokens: number): Promise<void> {
  const at = Date.now();
  await tx("readwrite", (s) => { s.put({ at, json, kb: Math.round((json.length * 2) / 1024), tokens, reason } satisfies BackupRow); });
  const del = backupsToDelete(await listBackups(), at);
  if (del.length) await tx("readwrite", (s) => { for (const k of del) s.delete(k); });
}

/** Pide al navegador que no borre los datos de la app cuando ande corto de espacio. */
export async function askPersistence(): Promise<boolean> {
  try { return (await navigator.storage?.persist?.()) ?? false; } catch { return false; }
}
