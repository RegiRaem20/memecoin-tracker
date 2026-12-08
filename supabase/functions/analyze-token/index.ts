// Función de Supabase (Deno): analiza una moneda y guarda la foto.
// La llama la web con la sesión de Mike; solo el dueño de la app puede usarla.
import { createClient } from "npm:@supabase/supabase-js@2";
import { analyzeToken } from "../_shared/analyze.ts";
import { isSolanaAddress } from "../_shared/base58.ts";
import { cors, json } from "../_shared/http.ts";
import { saveAnalysis } from "../_shared/store.ts";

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

  const { data: existing } = await db.from("tokens").select("archived,tracking").eq("mint", a.mint).maybeSingle();
  const restartTracking = !existing || existing.archived || existing.tracking !== "activo";
  const err = await saveAnalysis(db, a, { restartTracking });
  if (err) return json({ error: err }, 500);
  return json(a);
});
