import { supabase } from "./supabase";

export async function analyze(mint: string) {
  const { data, error } = await supabase.functions.invoke("analyze-token", { body: { mint } });
  if (error) {
    // Intentar mostrar el mensaje que devuelve la función.
    const ctx = (error as { context?: Response }).context;
    const body = ctx && typeof ctx.json === "function" ? await ctx.json().catch(() => null) : null;
    throw new Error(body?.error ?? error.message);
  }
  return data;
}
