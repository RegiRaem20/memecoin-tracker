import { base58Encode, base64ToBytes } from "./base58.ts";
import type { HoldersSummary, RawHolder } from "./types.ts";

/**
 * Decodifica la porción de una cuenta de token que pedimos a la RPC:
 * bytes 32..72 de la cuenta = dueño (32 bytes) + cantidad (u64 little-endian).
 */
export function decodeOwnerAndAmount(b64: string, decimals: number): RawHolder {
  const bytes = base64ToBytes(b64);
  const owner = base58Encode(bytes.slice(0, 32));
  let raw = 0n;
  for (let i = 7; i >= 0; i--) raw = (raw << 8n) | BigInt(bytes[32 + i]);
  return { owner, amount: Number(raw) / 10 ** decimals };
}

/** Suma las cuentas de un mismo dueño y ordena de mayor a menor. */
export function aggregateByOwner(accounts: RawHolder[]): RawHolder[] {
  const map = new Map<string, number>();
  for (const a of accounts) {
    if (a.amount <= 0) continue;
    map.set(a.owner, (map.get(a.owner) ?? 0) + a.amount);
  }
  return [...map.entries()]
    .map(([owner, amount]) => ({ owner, amount }))
    .sort((x, y) => y.amount - x.amount);
}

/**
 * Resume los holders. `isWallet` dice qué dueños son wallets de personas;
 * los que no (pools, bonding curve, programas) se apartan para no inflar el top 10.
 */
export function summarizeHolders(
  holders: RawHolder[],
  supply: number,
  isWallet: (owner: string) => boolean | null,
): HoldersSummary {
  const pct = (amount: number) => (supply > 0 ? (amount / supply) * 100 : 0);
  const excluded: HoldersSummary["excludedAccounts"] = [];
  const wallets: RawHolder[] = [];
  for (const h of holders) {
    if (isWallet(h.owner) === false) {
      excluded.push({ owner: h.owner, pct: pct(h.amount), reason: "pool, curva o programa" });
    } else {
      wallets.push(h);
    }
  }
  const top = wallets.slice(0, 10).map((h) => ({ owner: h.owner, pct: pct(h.amount) }));
  return {
    holderCount: wallets.length,
    top10Pct: supply > 0 ? top.reduce((s, h) => s + h.pct, 0) : null,
    excludedAccounts: excluded,
    top,
  };
}
