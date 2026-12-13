// Datos on-chain desde una RPC pública de Solana (gratis, sin registro) directamente desde el navegador.
// Se prueban varias RPC públicas por orden; el usuario puede poner la suya en Ajustes.

export const DEFAULT_RPCS = [
  "https://solana-rpc.publicnode.com",
  "https://api.mainnet-beta.solana.com",
];
const RPC_KEY = "memecoin-tracker-rpc";

export function rpcList(): string[] {
  const own = (typeof localStorage !== "undefined" ? localStorage.getItem(RPC_KEY) : null)?.trim();
  return own ? [own, ...DEFAULT_RPCS] : DEFAULT_RPCS;
}
export const getOwnRpc = () => localStorage.getItem(RPC_KEY) ?? "";
export const setOwnRpc = (url: string) => (url.trim() ? localStorage.setItem(RPC_KEY, url.trim()) : localStorage.removeItem(RPC_KEY));

import { netFetch, report } from "./net";

let preferred = 0;
// deno-lint-ignore no-explicit-any
export async function rpc<T = any>(method: string, params: unknown[]): Promise<T> {
  const list = rpcList();
  let lastErr: unknown = null;
  for (let k = 0; k < list.length; k++) {
    const url = list[(preferred + k) % list.length];
    try {
      // Sin reintentos en la misma RPC: si falla se prueba la siguiente de la lista.
      const res = await netFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, { source: "rpc", retries: 0, timeoutMs: 12_000 });
      const body = await res.json();
      if (body.error) { report("rpc", false, `${new URL(url).host}: ${body.error.message ?? "error"}`); throw new Error(`${new URL(url).host}: ${body.error.message ?? "error"}`); }
      preferred = (preferred + k) % list.length;
      return body.result as T;
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("Ninguna RPC pública respondió.");
}

export interface HolderRow { account: string; owner: string | null; amount: number; pct: number; label: string | null }

export interface OnchainSnapshot {
  at: number;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  isToken2022: boolean;
  supply: number;
  /** % del supply de los 10 mayores holders, sin contar la liquidez ni la curva. */
  top10Pct: number;
  top1Pct: number;
  holders: HolderRow[];
}

/** Authorities y mayores holders. 4 llamadas a la RPC. */
export async function fetchOnchain(mint: string, pairAddress: string | null): Promise<OnchainSnapshot> {
  // deno-lint-ignore no-explicit-any
  const acc: any = await rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
  const info = acc?.value?.data?.parsed?.info;
  if (!info) throw new Error("La RPC no devolvió el mint.");
  const decimals = Number(info.decimals ?? 0);
  const supply = Number(info.supply ?? 0) / 10 ** decimals;
  // deno-lint-ignore no-explicit-any
  const largest: any = await rpc("getTokenLargestAccounts", [mint]);
  const top: { address: string; uiAmount: number }[] = (largest?.value ?? []).map((x: { address: string; uiAmount: number | null; amount: string }) => ({
    address: x.address, uiAmount: x.uiAmount ?? Number(x.amount) / 10 ** decimals,
  }));
  // Dueños de esas cuentas, para separar la liquidez (pool / curva) de las wallets.
  // deno-lint-ignore no-explicit-any
  const owners: any = top.length ? await rpc("getMultipleAccounts", [top.map((t) => t.address), { encoding: "jsonParsed" }]) : { value: [] };
  const rows: HolderRow[] = top.map((t, i) => {
    const owner = owners?.value?.[i]?.data?.parsed?.info?.owner ?? null;
    const isPool = !!pairAddress && owner === pairAddress;
    return { account: t.address, owner, amount: t.uiAmount, pct: supply ? (t.uiAmount / supply) * 100 : 0, label: isPool ? "Liquidez / curva" : null };
  });
  // La cuenta más grande en una moneda de curva suele ser la propia curva aunque no coincida el dueño.
  if (!rows.some((r) => r.label) && rows[0] && rows[0].pct > 15 && pairAddress) rows[0].label = "Probable liquidez";
  const wallets = rows.filter((r) => !r.label);
  return {
    at: Date.now(),
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    isToken2022: acc?.value?.owner === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb",
    supply,
    top10Pct: wallets.slice(0, 10).reduce((a, r) => a + r.pct, 0),
    top1Pct: wallets[0]?.pct ?? 0,
    holders: rows,
  };
}
