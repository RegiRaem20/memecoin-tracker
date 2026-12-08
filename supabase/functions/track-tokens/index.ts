// Cron (cada minuto): precios gratis para la cartera de práctica, ejecución de órdenes
// pendientes y fotos completas de las monedas que toca, sin pasarse del cupo gratis.
import { createClient } from "npm:@supabase/supabase-js@2";
import { analyzeToken } from "../_shared/analyze.ts";
import { fetchMarkets } from "../_shared/dexscreener.ts";
import { json } from "../_shared/http.ts";
import { simulateBuy, simulateSell, triggerFill } from "../_shared/paper.ts";
import { loadPaper } from "../_shared/paperdb.ts";
import { budgetFactor, isDue, looksDead, snapshotIntervalMin } from "../_shared/schedule.ts";
import { saveAnalysis } from "../_shared/store.ts";

// Fotos completas como máximo por ejecución (cada una tarda unos segundos).
const MAX_SNAPSHOTS_PER_RUN = 5;

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "No autorizado" }, 401);

  const work = run().catch((e) => console.error("track-tokens:", e));
  // Responder enseguida y seguir trabajando: la llamada del cron corta a los 5 s.
  if (typeof EdgeRuntime !== "undefined") {
    EdgeRuntime.waitUntil(work);
    return json({ ok: true, started: true }, 202);
  }
  await work;
  return json({ ok: true });
});

async function run() {
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const heliusKey = Deno.env.get("HELIUS_API_KEY")!;

  const { data: locked } = await db.rpc("try_tracker_lock", { seconds: 140 });
  if (!locked) return;
  try {
    const now = new Date();
    const { data: tokens } = await db
      .from("tokens")
      .select("mint,tracking,tracking_started_at,last_snapshot_at,last_verdict")
      .eq("archived", false);
    const list = tokens ?? [];
    const verdictOf = new Map(list.map((t) => [t.mint, t.last_verdict]));

    const paper = await loadPaper(db);
    const position = new Map(paper.positions.map((p) => [p.mint, p.tokens]));
    const paperMints = new Set<string>([...position.keys(), ...paper.openOrders.map((o: { mint: string }) => o.mint)]);

    // 1. Precios (DexScreener, gratis) de todo lo que se sigue o está en la cartera.
    const live = new Set<string>([...list.filter((t) => t.tracking === "activo").map((t) => t.mint), ...paperMints]);
    let markets = new Map();
    try {
      markets = await fetchMarkets([...live]);
    } catch (e) {
      console.error("DexScreener:", e);
    }
    const ticks = [...paperMints]
      .map((mint) => ({ mint, m: markets.get(mint) }))
      .filter((x) => x.m?.priceUsd != null)
      .map(({ mint, m }) => ({
        mint, at: now.toISOString(), price_usd: m.priceUsd, price_sol: m.priceSol, mc_usd: m.marketCapUsd, liquidity_usd: m.liquidityUsd,
      }));
    if (ticks.length) await db.from("price_ticks").upsert(ticks);

    // 2. Órdenes pendientes de la práctica.
    for (const o of paper.openOrders) {
      const m = markets.get(o.mint);
      if (!m?.priceSol) continue;
      const fillPrice = triggerFill(
        { side: o.side, kind: o.kind, triggerPriceSol: o.trigger_price_sol == null ? null : Number(o.trigger_price_sol) },
        m.priceSol,
      );
      if (fillPrice == null) continue;
      const pool = { priceSol: fillPrice, priceUsd: m.priceUsd == null ? null : m.priceUsd * (fillPrice / m.priceSol), liquidityUsd: m.liquidityUsd };
      const held = position.get(o.mint) ?? 0;
      const exec = o.side === "compra"
        ? simulateBuy(Number(o.sol_amount), pool)
        : simulateSell(held * Number(o.token_fraction), pool);
      if (!exec) {
        await db.from("paper_orders").update({ status: "fallida", fail_reason: o.side === "venta" ? "No hay posición que vender" : "Importe demasiado pequeño", done_at: now.toISOString() })
          .eq("id", o.id).eq("status", "abierta");
        continue;
      }
      const mc = m.marketCapUsd == null ? null : m.marketCapUsd * (fillPrice / m.priceSol);
      const { data: ok } = await db.rpc("fill_paper_order", {
        p_order_id: o.id, p_tokens: exec.tokens, p_sol: exec.sol, p_price_sol: exec.priceSol, p_fee_sol: exec.feeSol,
        p_impact_pct: exec.impactPct, p_mc_usd: mc, p_verdict: verdictOf.get(o.mint) ?? null,
      });
      if (ok) position.set(o.mint, o.side === "compra" ? held + exec.tokens : held - exec.tokens);
    }

    // 3. Fotos completas (Helius) de las monedas a las que les toca.
    const monthStart = `${now.toISOString().slice(0, 8)}01`;
    const { data: usage } = await db.from("credit_usage").select("credits").gte("day", monthStart);
    const factor = budgetFactor((usage ?? []).reduce((s, r) => s + r.credits, 0), now);
    const due = list
      .filter((t) => t.tracking === "activo")
      .filter((t) => isDue({ addedAt: t.tracking_started_at, lastSnapshotAt: t.last_snapshot_at, hasOpenPaper: paperMints.has(t.mint) }, now, factor))
      .sort((a, b) => (a.last_snapshot_at ?? "").localeCompare(b.last_snapshot_at ?? ""))
      .slice(0, MAX_SNAPSHOTS_PER_RUN);

    for (const t of due) {
      const a = await analyzeToken(t.mint, heliusKey);
      const err = await saveAnalysis(db, a);
      if (err) console.error(t.mint, err);
      if (!paperMints.has(t.mint) && looksDead(a.market?.liquidityUsd ?? null, a.market?.volume24hUsd ?? null)) {
        await db.from("tokens").update({ tracking: "muerta" }).eq("mint", t.mint);
      }
    }

    // 4. Pasados 7 días, se deja de seguir lo que no está en la cartera de práctica.
    for (const t of list.filter((x) => x.tracking === "activo")) {
      const age = now.getTime() - new Date(t.tracking_started_at).getTime();
      if (snapshotIntervalMin(age, paperMints.has(t.mint)) === null) {
        await db.from("tokens").update({ tracking: "terminado" }).eq("mint", t.mint);
      }
    }
  } finally {
    await db.rpc("release_tracker_lock");
  }
}
