import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatedNumber, ChangePill } from "../ui/Animated";
import { useApp } from "../core/AppContext";
import { lastKnown, pointAt } from "../core/history";
import { checkToken } from "../core/check";
import { ScoreBadge } from "../ui/CheckPanel";
import TokenAvatar from "../ui/TokenAvatar";
import { getOwnRpc, setOwnRpc } from "../core/solana";
import { deathMeter } from "../core/library";
import Sparkline from "../ui/Sparkline";
import { exportState, importState, storageUsedKb } from "../core/storage";
import { ago, PROTOCOL_LABEL, shortAddr, signedPct, usd } from "../lib/format";

type SortKey = "nombre" | "mc" | "liq" | "vol" | "m5" | "h1" | "h24" | "visita" | "edad" | "fiab" | "anadida";
const SORT_KEY = "memecoin-tracker-orden";

export default function Home() {
  const { state, markets, addToken, update, previousVisit, catchUp } = useApp();
  const [mint, setMint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(() => {
    try { return JSON.parse(localStorage.getItem(SORT_KEY) ?? "") ; } catch { return { key: "anadida", dir: -1 }; }
  });
  const [view, setView] = useState<"tarjetas" | "tabla">(() => (localStorage.getItem("memecoin-tracker-vista") as "tabla") ?? "tarjetas");
  useEffect(() => { localStorage.setItem("memecoin-tracker-vista", view); }, [view]);
  const [rpcUrl, setRpcUrl] = useState(getOwnRpc());
  const [rpcSaved, setRpcSaved] = useState(false);
  const [filter, setFilter] = useState<"todas" | "activas" | "curva" | "migrada">("todas");
  useEffect(() => { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); }, [sort]);
  const by = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "nombre" || key === "edad" ? 1 : -1 }));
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

  const rows = Object.values(state.tokens)
    .filter((t) => filter === "todas" || (filter === "activas" ? t.active : t.phase === filter))
    .map((t) => {
      const m = markets.get(t.mint);
      const h = state.history[t.mint] ?? [];
      const then = previousVisit ? pointAt(h, previousVisit) : null;
      const mcNow = m?.marketCapUsd ?? lastKnown(h, 3);
      const change = then?.[3] && mcNow ? ((mcNow - then[3]) / then[3]) * 100 : null;
      const check = m ? checkToken(t, m, null) : null;
      const v: Record<SortKey, number | string | null> = {
        nombre: (t.symbol ?? t.mint).toLowerCase(), mc: mcNow, liq: m?.liquidityUsd ?? lastKnown(h, 4), vol: m?.volume24hUsd ?? lastKnown(h, 5),
        m5: m?.change?.m5 ?? null, h1: m?.change?.h1 ?? null, h24: m?.change?.h24 ?? null, visita: change,
        edad: t.pairCreatedAt ? Date.now() - t.pairCreatedAt : null, fiab: check?.score ?? null, anadida: t.addedAt,
      };
      return { t, m, mcNow, change, check, v };
    })
    .sort((a, b) => {
      const x = a.v[sort.key], y = b.v[sort.key];
      if (x == null && y == null) return 0;
      if (x == null) return 1; // sin dato siempre al final
      if (y == null) return -1;
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  const Th = ({ k, children, title }: { k: SortKey; children: React.ReactNode; title?: string }) => (
    <th className={`sortable ${sort.key === k ? "on" : ""}`} onClick={() => by(k)} title={title ?? "Ordenar"}>
      {children}{sort.key === k ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
    </th>
  );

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

      <div className="list-head">
        <h2>Monedas</h2>
        <div className="seg">
          {(["todas", "activas", "curva", "migrada"] as const).map((f) => (
            <button key={f} className={filter === f ? "on" : ""} onClick={() => setFilter(f)}>{{ todas: "Todas", activas: "En seguimiento", curva: "En curva", migrada: "Migradas" }[f]}</button>
          ))}
        </div>
        <div className="seg">
          <button className={view === "tarjetas" ? "on" : ""} onClick={() => setView("tarjetas")}>Tarjetas</button>
          <button className={view === "tabla" ? "on" : ""} onClick={() => setView("tabla")}>Tabla</button>
        </div>
        <label className="sortsel">Ordenar por
          <select value={`${sort.key}:${sort.dir}`} onChange={(e) => { const [key, dir] = e.target.value.split(":"); setSort({ key: key as SortKey, dir: Number(dir) as 1 | -1 }); }}>
            <option value="anadida:-1">Añadida (recientes)</option>
            <option value="edad:1">Par más nuevo</option>
            <option value="edad:-1">Par más antiguo</option>
            <option value="mc:-1">Market cap (mayor)</option>
            <option value="mc:1">Market cap (menor)</option>
            <option value="liq:-1">Liquidez</option>
            <option value="vol:-1">Volumen 24 h</option>
            <option value="m5:-1">Subida 5 min</option>
            <option value="h1:-1">Subida 1 h</option>
            <option value="h24:-1">Subida 24 h</option>
            <option value="visita:-1">Cambio desde tu visita</option>
            <option value="fiab:-1">Fiabilidad (mejor)</option>
            <option value="nombre:1">Nombre</option>
          </select>
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{Object.keys(state.tokens).length ? "Ninguna moneda con este filtro." : "Aún no sigues ninguna. Pega un contrato arriba."}</p>
      ) : view === "tarjetas" ? (
        <div className="cards">
          {rows.map(({ t, m, mcNow, change, check, v }) => {
            const h = (state.history[t.mint] ?? []).filter((p) => p[0] > Date.now() - 24 * 3600_000 && p[3] != null).map((p) => p[3] as number);
            const spark = h.length >= 2 ? h : (state.daily?.[t.mint] ?? []).slice(-14).map((d) => d.avgMc ?? 0);
            const ch24 = m?.change?.h24 ?? null;
            return (
              <Link key={t.mint} to={`/token/${t.mint}`} className={`coincard ${t.active ? "" : "off"} ${ch24 == null ? "" : ch24 >= 0 ? "win" : "loss"}`}
                style={t.headerUrl ? { ["--banner" as string]: `url("${t.headerUrl}")` } : undefined}>
                <div className={`cc-banner ${t.headerUrl ? "has" : ""}`} />
                <div className="cc-top">
                  <TokenAvatar t={t} size="md" />
                  <div className="cc-name"><b>{t.symbol ?? shortAddr(t.mint)}</b><span className="muted small">{t.name}</span></div>
                  {check && <ScoreBadge r={check} />}
                </div>
                {(() => { const d = deathMeter(m, state.history[t.mint] ?? [], state.daily?.[t.mint] ?? []); return d.level !== "viva" || state.graves?.[t.mint] ? <span className={`deathbadge ${state.graves?.[t.mint] ? "muerta" : d.level}`}>{state.graves?.[t.mint] ? "⚰ En el cementerio" : d.level === "muerta" ? "⚰ Muerta" : d.level === "agonizando" ? "Agonizando" : "Enferma"} · {d.score}</span> : null; })()}
                <div className="cc-mc"><AnimatedNumber value={mcNow} format={usd} /></div>
                <Sparkline values={spark} width={260} height={46} />
                <div className="cc-pills">
                  <ChangePill label="5m" value={m?.change?.m5} />
                  <ChangePill label="1h" value={m?.change?.h1} />
                  <ChangePill label="24h" value={ch24} />
                </div>
                <div className="cc-foot muted small">
                  <span>Liq. {usd(v.liq as number | null)}</span>
                  <span>Vol. {usd(v.vol as number | null)}</span>
                  <span>{ago(t.pairCreatedAt).replace("hace ", "")}</span>
                  {change != null && <span className={change >= 0 ? "up" : "down"}>{signedPct(change)} desde tu visita</span>}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <table className="coins">
          <thead>
            <tr>
              <Th k="nombre">Moneda</Th><Th k="mc">MC</Th><Th k="liq">Liquidez</Th><Th k="vol">Vol. 24 h</Th>
              <Th k="m5">5m</Th><Th k="h1">1h</Th><Th k="h24">24h</Th><Th k="visita">Desde tu visita</Th>
              <Th k="edad" title="Edad del par">Edad</Th><Th k="fiab" title="Nota del chequeo rápido (sin velas). Entra en la moneda para el chequeo completo.">Fiabilidad</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, m, mcNow, change, check, v }) => (
              <tr key={t.mint} className={t.active ? "" : "muted"} onClick={() => navigate(`/token/${t.mint}`)} style={{ cursor: "pointer" }}>
                <td>
                  <Link to={`/token/${t.mint}`} className="coin"><TokenAvatar t={t} size="sm" /><b>{t.symbol ?? shortAddr(t.mint)}</b></Link>
                  <div className="muted small">{t.name} · {PROTOCOL_LABEL[t.protocol]} · {t.phase === "migrada" ? "Migrated" : t.phase === "curva" ? "Curva" : "—"}{t.active ? "" : " · parado"}</div>
                </td>
                <td><AnimatedNumber value={mcNow} format={usd} /></td>
                <td>{usd(v.liq as number | null)}</td>
                <td>{usd(v.vol as number | null)}</td>
                <td><ChangePill label="" value={m?.change?.m5} /></td>
                <td><ChangePill label="" value={m?.change?.h1} /></td>
                <td><ChangePill label="" value={m?.change?.h24} /></td>
                <td className={change == null ? "" : change >= 0 ? "up" : "down"}><b>{signedPct(change)}</b></td>
                <td>{ago(t.pairCreatedAt).replace("hace ", "")}</td>
                <td>{check ? <ScoreBadge r={check} /> : "—"}</td>
              </tr>
            ))}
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

      <h2>Ajustes</h2>
      <div className="card stack">
        <label>RPC de Solana propia (opcional)
          <div className="row">
            <input placeholder="Vacío = RPC públicas gratuitas (publicnode, solana.com)" value={rpcUrl} onChange={(e) => { setRpcUrl(e.target.value); setRpcSaved(false); }} />
            <button className="secondary" onClick={() => { setOwnRpc(rpcUrl); setRpcSaved(true); }}>{rpcSaved ? "Guardada" : "Guardar"}</button>
          </div>
        </label>
        <p className="muted small">Solo hace falta si las RPC públicas fallan al leer holders. Puedes pegar la URL de una RPC gratuita (por ejemplo, la de tu cuenta gratis de Helius). Se guarda solo en este navegador.</p>
      </div>
    </>
  );
}
