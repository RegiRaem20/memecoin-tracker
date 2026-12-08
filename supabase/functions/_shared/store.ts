import type { Analysis } from "./analyze.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** Guarda una foto y actualiza la moneda. Devuelve un mensaje de error o null. */
export async function saveAnalysis(db: Db, a: Analysis, opts: { restartTracking?: boolean } = {}): Promise<string | null> {
  const tokenRow: Record<string, unknown> = {
    mint: a.mint,
    name: a.market?.name ?? null,
    symbol: a.market?.symbol ?? null,
    protocol: a.protocol,
    phase: a.phase,
    last_verdict: a.verdict,
    last_snapshot_at: a.takenAt,
  };
  // Pegar de nuevo una moneda archivada o terminada vuelve a seguirla desde cero.
  if (opts.restartTracking) {
    tokenRow.archived = false;
    tokenRow.tracking = "activo";
    tokenRow.tracking_started_at = a.takenAt;
  }
  const { error: tokErr } = await db.from("tokens").upsert(tokenRow);
  if (tokErr) return `Base de datos: ${tokErr.message}`;

  const { error: snapErr } = await db.from("snapshots").insert({
    mint: a.mint,
    taken_at: a.takenAt,
    phase: a.phase,
    market: a.market,
    mint_info: a.mintInfo,
    holders: a.holders,
    rules: a.rules,
    verdict: a.verdict,
    credits_used: a.creditsUsed,
    errors: a.errors,
  });
  if (snapErr) return `Base de datos: ${snapErr.message}`;

  if (a.market?.priceUsd != null) {
    await db.from("price_ticks").upsert({
      mint: a.mint,
      at: a.takenAt,
      price_usd: a.market.priceUsd,
      price_sol: a.market.priceSol,
      mc_usd: a.market.marketCapUsd,
      liquidity_usd: a.market.liquidityUsd,
    });
  }
  await db.rpc("add_credits", { amount: a.creditsUsed });
  return null;
}
