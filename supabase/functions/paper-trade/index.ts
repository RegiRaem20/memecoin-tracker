// Modo práctica: comprar, vender, cancelar y reiniciar con saldo ficticio.
// Solo el dueño de la app. Las órdenes a mercado usan el precio del momento (DexScreener).
import { createClient } from "npm:@supabase/supabase-js@2";
import { fetchMarket } from "../_shared/dexscreener.ts";
import { cors, json } from "../_shared/http.ts";
import { mcToPriceSol, simulateBuy, simulateSell } from "../_shared/paper.ts";
import { loadPaper } from "../_shared/paperdb.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Usa POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const userClient = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: isOwner, error: ownerErr } = await userClient.rpc("is_owner");
  if (ownerErr || isOwner !== true) return json({ error: "No autorizado" }, 403);

  const db = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  try {
    switch (body.action) {
      case "buy":
        return await buy(db, body);
      case "sell":
        return await sell(db, body);
      case "cancel": {
        const { error } = await db.from("paper_orders").update({ status: "cancelada", done_at: new Date().toISOString() })
          .eq("id", body.orderId).eq("status", "abierta");
        return error ? json({ error: error.message }, 500) : json({ ok: true });
      }
      case "reset":
        return await reset(db, body);
      default:
        return json({ error: "Acción desconocida" }, 400);
    }
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

// deno-lint-ignore no-explicit-any
type Db = any;
const fail = (msg: string) => json({ error: msg }, 400);

async function tokenRow(db: Db, mint: string) {
  const { data } = await db.from("tokens").select("mint,last_verdict,tracking").eq("mint", mint).maybeSingle();
  return data;
}

async function freshMarket(mint: string) {
  const m = await fetchMarket(mint);
  if (!m?.priceSol) throw new Error("No hay precio en SOL para esta moneda ahora mismo (el par no cotiza contra SOL o DexScreener no responde).");
  return m;
}

// deno-lint-ignore no-explicit-any
async function buy(db: Db, b: any) {
  const t = await tokenRow(db, b.mint);
  if (!t) return fail("Analiza la moneda primero para poder practicar con ella.");
  const sol = Number(b.solAmount);
  if (!(sol > 0)) return fail("Indica cuántos SOL quieres gastar.");

  const paper = await loadPaper(db);
  const reserved = paper.openOrders
    .filter((o: { side: string }) => o.side === "compra")
    .reduce((s: number, o: { sol_amount: number }) => s + Number(o.sol_amount), 0);
  const available = paper.cash - reserved;
  if (sol > available + 1e-9) return fail(`Saldo insuficiente: tienes ${available.toFixed(3)} SOL disponibles.`);

  const m = await freshMarket(b.mint);
  const base = {
    session: paper.account.session, mint: b.mint, side: "compra", sol_amount: sol,
    note: b.note ?? null, verdict_at_creation: t.last_verdict,
  };
  // Seguir la moneda mientras haya práctica abierta con ella.
  if (t.tracking !== "activo") await db.from("tokens").update({ tracking: "activo" }).eq("mint", b.mint);

  if (b.kind === "limite") {
    const target = mcToPriceSol(Number(b.triggerMcUsd), m.marketCapUsd ?? 0, m.priceSol!);
    if (!target) return fail("Indica el market cap al que quieres comprar.");
    if (target >= m.priceSol!) return fail("Ese market cap está por encima del actual: para comprar ya, usa una orden a mercado.");
    const { data, error } = await db.from("paper_orders")
      .insert({ ...base, kind: "limite", trigger_price_sol: target, trigger_mc_usd: Number(b.triggerMcUsd) }).select().single();
    return error ? json({ error: error.message }, 500) : json({ ok: true, order: data });
  }

  const exec = simulateBuy(sol, { priceSol: m.priceSol!, priceUsd: m.priceUsd, liquidityUsd: m.liquidityUsd });
  if (!exec) return fail("Importe demasiado pequeño para cubrir las comisiones.");
  return await insertAndFill(db, { ...base, kind: "mercado" }, exec, m.marketCapUsd, t.last_verdict);
}

// deno-lint-ignore no-explicit-any
async function sell(db: Db, b: any) {
  const t = await tokenRow(db, b.mint);
  if (!t) return fail("Moneda desconocida.");
  const fraction = Number(b.fraction);
  if (!(fraction > 0 && fraction <= 1)) return fail("Indica qué parte de la posición vender (por ejemplo 50%).");
  const paper = await loadPaper(db);
  const held = paper.positions.find((p) => p.mint === b.mint)?.tokens ?? 0;
  if (held <= 0) return fail("No tienes posición abierta en esta moneda.");

  const m = await freshMarket(b.mint);
  const base = { session: paper.account.session, mint: b.mint, side: "venta", token_fraction: fraction, verdict_at_creation: t.last_verdict, note: b.note ?? null };

  if (b.kind === "limite" || b.kind === "stop") {
    const target = mcToPriceSol(Number(b.triggerMcUsd), m.marketCapUsd ?? 0, m.priceSol!);
    if (!target) return fail("Indica el market cap de la orden.");
    if (b.kind === "limite" && target <= m.priceSol!) return fail("Una venta límite tiene que estar por encima del market cap actual.");
    if (b.kind === "stop" && target >= m.priceSol!) return fail("Un stop-loss tiene que estar por debajo del market cap actual.");
    const { data, error } = await db.from("paper_orders")
      .insert({ ...base, kind: b.kind, trigger_price_sol: target, trigger_mc_usd: Number(b.triggerMcUsd) }).select().single();
    return error ? json({ error: error.message }, 500) : json({ ok: true, order: data });
  }

  const exec = simulateSell(held * fraction, { priceSol: m.priceSol!, priceUsd: m.priceUsd, liquidityUsd: m.liquidityUsd });
  if (!exec) return fail("No se pudo simular la venta.");
  return await insertAndFill(db, { ...base, kind: "mercado" }, exec, m.marketCapUsd, t.last_verdict);
}

// deno-lint-ignore no-explicit-any
async function insertAndFill(db: Db, order: Record<string, unknown>, exec: any, mcUsd: number | null, verdict: string | null) {
  const { data: o, error } = await db.from("paper_orders").insert(order).select().single();
  if (error) return json({ error: error.message }, 500);
  const { data: ok, error: fillErr } = await db.rpc("fill_paper_order", {
    p_order_id: o.id, p_tokens: exec.tokens, p_sol: exec.sol, p_price_sol: exec.priceSol, p_fee_sol: exec.feeSol,
    p_impact_pct: exec.impactPct, p_mc_usd: mcUsd, p_verdict: verdict,
  });
  if (fillErr || !ok) return json({ error: fillErr?.message ?? "No se pudo ejecutar la orden" }, 500);
  return json({ ok: true, order: o, execution: exec });
}

// deno-lint-ignore no-explicit-any
async function reset(db: Db, b: any) {
  const startingSol = Number(b.startingSol);
  if (!(startingSol > 0 && startingSol <= 10_000)) return fail("Saldo inicial no válido.");
  const { data: acc } = await db.from("paper_account").select("session").eq("id", 1).single();
  await db.from("paper_orders").update({ status: "cancelada", done_at: new Date().toISOString() })
    .eq("session", acc.session).eq("status", "abierta");
  const { error } = await db.from("paper_account")
    .update({ starting_sol: startingSol, session: acc.session + 1, started_at: new Date().toISOString() }).eq("id", 1);
  return error ? json({ error: error.message }, 500) : json({ ok: true });
}
