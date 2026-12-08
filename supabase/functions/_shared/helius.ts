import { aggregateByOwner, decodeOwnerAndAmount } from "./holders.ts";
import type { MintInfo, RawHolder } from "./types.ts";

export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const TOKEN_2022_PROGRAM = "TokenzQdBNbLqP7VsjWyGcRmVVvNcVbnSnbGt3TPhVNE";
export const SYSTEM_PROGRAM = "11111111111111111111111111111111";

// Coste en créditos de Helius (helius.dev/docs/billing/credits, consultado 2026-12-08).
const CREDIT_COST: Record<string, number> = { getProgramAccounts: 10 };

// Extensiones Token-2022 que dan a alguien poder para bloquear o retirar tokens de tu wallet.
const RISKY_EXTENSIONS = new Set(["permanentDelegate", "nonTransferable", "defaultAccountState", "pausableConfig"]);

export class Helius {
  credits = 0;
  constructor(private apiKey: string) {}

  // deno-lint-ignore no-explicit-any
  async rpc(method: string, params: unknown[]): Promise<any> {
    this.credits += CREDIT_COST[method] ?? 1;
    const res = await fetch(`https://mainnet.helius-rpc.com/?api-key=${this.apiKey}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    if (!res.ok) throw new Error(`Helius respondió ${res.status} en ${method}`);
    const body = await res.json();
    if (body.error) throw new Error(`Helius ${method}: ${body.error.message ?? JSON.stringify(body.error)}`);
    return body.result;
  }

  async mintInfo(mint: string): Promise<MintInfo | null> {
    const r = await this.rpc("getAccountInfo", [mint, { encoding: "jsonParsed" }]);
    return parseMintAccount(r?.value);
  }

  /** Todas las cuentas de ese token, agrupadas por dueño. */
  async holders(mint: string, tokenProgram: string, decimals: number): Promise<RawHolder[]> {
    const r = await this.rpc("getProgramAccounts", [
      tokenProgram,
      {
        encoding: "base64",
        dataSlice: { offset: 32, length: 40 },
        filters: [{ memcmp: { offset: 0, bytes: mint } }],
      },
    ]);
    // deno-lint-ignore no-explicit-any
    const accounts = (r as any[]).map((a) => decodeOwnerAndAmount(a.account.data[0], decimals));
    return aggregateByOwner(accounts);
  }

  /** Para cada dueño: true si es una wallet normal, false si es un programa (pool, curva). */
  async classifyOwners(owners: string[]): Promise<Map<string, boolean>> {
    const out = new Map<string, boolean>();
    for (let i = 0; i < owners.length; i += 100) {
      const chunk = owners.slice(i, i + 100);
      const r = await this.rpc("getMultipleAccounts", [chunk, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
      // deno-lint-ignore no-explicit-any
      (r.value as any[]).forEach((acc, j) => out.set(chunk[j], classifyAccountOwner(acc)));
    }
    return out;
  }
}

/** Una cuenta sin datos o del System Program es una wallet; si no, pertenece a un programa. */
// deno-lint-ignore no-explicit-any
export function classifyAccountOwner(acc: any): boolean {
  if (acc == null) return true;
  if (acc.executable) return false;
  return acc.owner === SYSTEM_PROGRAM;
}

// deno-lint-ignore no-explicit-any
export function parseMintAccount(value: any): MintInfo | null {
  const info = value?.data?.parsed?.info;
  if (!info || value?.data?.parsed?.type !== "mint") return null;
  const decimals = Number(info.decimals ?? 0);
  // deno-lint-ignore no-explicit-any
  const extensions: any[] = Array.isArray(info.extensions) ? info.extensions : [];
  let transferFeeBps: number | null = null;
  const risky: string[] = [];
  for (const ext of extensions) {
    if (ext.extension === "transferFeeConfig") {
      const s = ext.state ?? {};
      transferFeeBps = Math.max(
        Number(s.newerTransferFee?.transferFeeBasisPoints ?? 0),
        Number(s.olderTransferFee?.transferFeeBasisPoints ?? 0),
      );
    }
    if (RISKY_EXTENSIONS.has(ext.extension)) {
      // Un delegado permanente vacío (null) no da poder a nadie.
      if (ext.extension === "permanentDelegate" && !ext.state?.delegate) continue;
      if (ext.extension === "defaultAccountState" && ext.state?.accountState !== "frozen") continue;
      risky.push(ext.extension);
    }
  }
  return {
    tokenProgram: value.owner,
    isToken2022: value.owner === TOKEN_2022_PROGRAM,
    mintAuthority: info.mintAuthority ?? null,
    freezeAuthority: info.freezeAuthority ?? null,
    decimals,
    supply: Number(info.supply ?? 0) / 10 ** decimals,
    transferFeeBps,
    riskyExtensions: risky,
  };
}
