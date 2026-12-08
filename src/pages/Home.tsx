import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { analyze } from "../lib/analyze";
import { ago, PHASE_LABEL, PROTOCOL_LABEL, shortAddr, VERDICT_LABEL } from "../lib/format";
import { supabase } from "../lib/supabase";
import { MONTHLY_CREDITS } from "../../supabase/functions/_shared/schedule.ts";

interface TokenRow {
  mint: string;
  name: string | null;
  symbol: string | null;
  protocol: string | null;
  phase: string | null;
  last_verdict: string | null;
  last_snapshot_at: string | null;
  tracking: string | null;
}


export default function Home() {
  const [tokens, setTokens] = useState<TokenRow[]>([]);
  const [credits, setCredits] = useState(0);
  const [mint, setMint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  async function load() {
    const { data } = await supabase
      .from("tokens")
      .select("mint,name,symbol,protocol,phase,last_verdict,last_snapshot_at,tracking")
      .eq("archived", false)
      .order("last_snapshot_at", { ascending: false });
    setTokens(data ?? []);
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    const { data: c } = await supabase.from("credit_usage").select("credits").gte("day", monthStart.toISOString().slice(0, 10));
    setCredits((c ?? []).reduce((s, r) => s + r.credits, 0));
  }

  useEffect(() => {
    load();
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await analyze(mint.trim());
      navigate(`/token/${mint.trim()}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <form onSubmit={add} className="card row">
        <input placeholder="Pega el contrato de la memecoin" value={mint} onChange={(e) => setMint(e.target.value)} required />
        <button disabled={busy}>{busy ? "Analizando…" : "Analizar"}</button>
      </form>
      {error && <p className="error">{error}</p>}

      <h2>Monedas seguidas</h2>
      {tokens.length === 0 ? (
        <p className="muted">Aún no hay ninguna. Pega un contrato arriba.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Moneda</th><th>Protocolo</th><th>Fase</th><th>Veredicto</th><th>Última foto</th><th>Seguimiento</th></tr>
          </thead>
          <tbody>
            {tokens.map((t) => (
              <tr key={t.mint}>
                <td><Link to={`/token/${t.mint}`}>{t.symbol ?? shortAddr(t.mint)}</Link> <span className="muted">{t.name}</span></td>
                <td>{PROTOCOL_LABEL[t.protocol ?? ""] ?? "—"}</td>
                <td>{PHASE_LABEL[t.phase ?? ""] ?? "—"}</td>
                <td><span className={`badge ${t.last_verdict}`}>{VERDICT_LABEL[t.last_verdict ?? ""] ?? "—"}</span></td>
                <td>{ago(t.last_snapshot_at)}</td>
                <td>{t.tracking === "activo" ? "Activo" : t.tracking === "muerta" ? "Parado (muerta)" : "Terminado"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <p className="muted small">
        Créditos de Helius este mes: {credits.toLocaleString("es-ES")} de {MONTHLY_CREDITS.toLocaleString("es-ES")}.
      </p>
    </>
  );
}
