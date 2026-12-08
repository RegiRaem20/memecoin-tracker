import { portfolio, type Fill } from "./paper.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

export interface AccountRow {
  starting_sol: number;
  session: number;
  started_at: string;
}

/** Cuenta de práctica, ejecuciones de la sesión actual y cartera calculada. */
export async function loadPaper(db: Db) {
  const { data: account } = await db.from("paper_account").select("starting_sol,session,started_at").eq("id", 1).single();
  const acc: AccountRow = { ...account, starting_sol: Number(account.starting_sol) };
  const { data: fillRows } = await db
    .from("paper_fills")
    .select("mint,side,tokens,sol,at,verdict")
    .eq("session", acc.session)
    .order("at");
  // deno-lint-ignore no-explicit-any
  const fills: Fill[] = (fillRows ?? []).map((f: any) => ({ ...f, tokens: Number(f.tokens), sol: Number(f.sol) }));
  const { data: orders } = await db.from("paper_orders").select("*").eq("status", "abierta").eq("session", acc.session);
  return { account: acc, fills, openOrders: orders ?? [], ...portfolio(fills, acc.starting_sol) };
}
