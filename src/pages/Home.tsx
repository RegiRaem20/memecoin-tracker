import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatedNumber, ChangePill } from "../ui/Animated";
import { useApp } from "../core/AppContext";
import { pointAt } from "../core/history";
import { exportState, importState, storageUsedKb } from "../core/storage";
import { ago, PHASE_LABEL, PROTOCOL_LABEL, shortAddr, signedPct, usd } from "../lib/format";

export default function Home() {
  const { state, markets, addToken, update, previousVisit, catchUp } = useApp();
  const [mint, setMint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await addToken(mint);
      navigate(`/token/${mint.trim()}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  function download() {
    const blob = new Blob([exportState(state)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `memecoin-tracker-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
  }

  async function restore(file: File) {
    try {
      const s = importState(await file.text());
      if (confirm("Esto sustituye todo lo guardado en este navegador por la copia. ¿Seguir?")) update(() => s);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const tokens = Object.values(state.tokens).sort((a, b) => Number(b.active) - Number(a.active) || b.addedAt.localeCompare(a.addedAt));

  return (
    <>
      <form onSubmit={add} className="card row">
        <input placeholder="Pega el contrato de la memecoin" value={mint} onChange={(e) => setMint(e.target.value)} required />
        <button disabled={busy}>{busy ? "Buscando…" : "Seguir"}</button>
      </form>
      {error && <p className="error">{error}</p>}

      {catchUp.since && !catchUp.running && (
        <div className="card small" style={{ marginTop: 16 }}>
          <strong>Mientras estaba cerrada ({ago(catchUp.since)} hasta ahora):</strong> recuperado el precio de {catchUp.done - catchUp.errors.length} de{" "}
          {catchUp.total} monedas y {catchUp.filled === 1 ? "se ejecutó 1 orden" : `se ejecutaron ${catchUp.filled} órdenes`} de práctica.
          {catchUp.errors.length > 0 && <span className="error"> Sin datos: {catchUp.errors.join(" · ")}</span>}
        </div>
      )}

      <h2>Monedas</h2>
      {tokens.length === 0 ? (
        <p className="muted">Aún no sigues ninguna. Pega un contrato arriba.</p>
      ) : (
        <table>
          <thead>
            <tr><th>Moneda</th><th>MC</th><th>5m</th><th>1h</th><th>24h</th><th>Desde tu última visita</th><th>Fase</th></tr>
          </thead>
          <tbody>
            {tokens.map((t) => {
              const m = markets.get(t.mint);
              const h = state.history[t.mint] ?? [];
              const then = previousVisit ? pointAt(h, previousVisit) : null;
              const mcNow = m?.marketCapUsd ?? h.at(-1)?.[3] ?? null;
              const change = then?.[3] && mcNow ? ((mcNow - then[3]) / then[3]) * 100 : null;
              return (
                <tr key={t.mint} className={t.active ? "" : "muted"}>
                  <td>
                    <Link to={`/token/${t.mint}`} className="coin"><span className="avatar sm">{(t.symbol ?? "?").slice(0, 2).toUpperCase()}</span><b>{t.symbol ?? shortAddr(t.mint)}</b></Link>{" "}
                    <span className="muted small">{t.name}{t.active ? "" : " · parado"}</span>
                  </td>
                  <td><AnimatedNumber value={mcNow} format={usd} /></td>
                  <td><ChangePill label="" value={m?.change?.m5} /></td>
                  <td><ChangePill label="" value={m?.change?.h1} /></td>
                  <td><ChangePill label="" value={m?.change?.h24} /></td>
                  <td className={change == null ? "" : change >= 0 ? "up" : "down"}><b>{signedPct(change)}</b></td>
                  <td className="small muted">{PROTOCOL_LABEL[t.protocol]} · {t.phase === "migrada" ? "Migrated" : t.phase === "curva" ? "Curva" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <h2>Copia de seguridad</h2>
      <p className="muted small">
        Tus monedas, el historial y la práctica se guardan solo en este navegador ({storageUsedKb()} KB). Si borras los datos del navegador se pierden:
        descarga una copia de vez en cuando. La copia también sirve para pasar tus datos a otro dispositivo.
      </p>
      <div className="row">
        <button className="secondary" onClick={download}>Descargar copia</button>
        <button className="secondary" onClick={() => fileRef.current?.click()}>Restaurar copia</button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
      </div>
    </>
  );
}
