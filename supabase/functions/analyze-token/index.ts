// Función de Supabase (Deno): analiza una moneda y guarda la foto.
// La llama la web con la sesión de Mike; solo el dueño de la app puede usarla.
import { createClient } from "npm:@supabase/supabase-js@2";
import { analyzeToken } from "../_shared/analyze.ts";
import { isSolanaAddress } from "../_shared/base58.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Usa POST" }, 405);

  const url = Deno.env.get("SUPABASE_URL")!;
  const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const heliusKey = Deno.env.get("HELIUS_API_KEY");
  if (!heliusKey) return json({ error: "Falta el secreto HELIUS_API_KEY en Supabase" }, 500);

  // 1. Solo el dueño de la app.
  const userClient = createClient(url, anon, {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
  });
  const { data: isOwner, error: ownerErr } = await userClient.rpc("is_owner");
  if (ownerErr || isOwner !== true) return json({ error: "No autorizado" }, 403);

  // 2. Validar el contrato.
  const { mint } = await req.json().catch(() => ({ mint: null }));
  const address = typeof mint === "string" ? mint.trim() : "";
  if (!isSolanaAddress(address)) return json({ error: "Eso no parece un contrato de Solana" }, 400);

  // 3. Analizar y guardar.
  const a = await analyzeToken(address, heliusKey);
  const db = createClient(url, service);

  const { error: tokErr } = await db.from("tokens").upsert({
    mint: a.mint,
    name: a.market?.name ?? null,
    symbol: a.market?.symbol ?? null,
    protocol: a.protocol,
    phase: a.phase,
    last_verdict: a.verdict,
    last_snapshot_at: a.takenAt,
  });
  if (tokErr) return json({ error: `Base de datos: ${tokErr.message}` }, 500);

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
  if (snapErr) return json({ error: `Base de datos: ${snapErr.message}` }, 500);

  await db.rpc("add_credits", { amount: a.creditsUsed });
  return json(a);
});
