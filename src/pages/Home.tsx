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
import { ListDots, listsOf } from "../ui/Lists";
import { DEFAULT_PREFS } from "../core/alerts";
import { athOf } from "../core/ath";
import { exportState, importState, lastExportAt, markExported, storageUsedKb } from "../core/storage";
import { BackupList, downloadBackup } from "../ui/DataGuard";
import { ago, price, PROTOCOL_LABEL, shortAddr, signedPct, usd } from "../lib/format";

type SortKey = "nombre" | "mc" | "liq" | "vol" | "m5" | "h1" | "h6" | "h24" | "visita" | "edad" | "fiab" | "anadida" | "precio" | "txns" | "volw" | "presion" | "muerte" | "ath";
type Win = "m5" | "h1" | "h6" | "h24";
const WIN_LABEL: Record<Win, string> = { m5: "5M", h1: "1H", h6: "6H", h24: "24H" };
type Col = "precio" | "edad" | "txns" | "volw" | "presion" | "m5" | "h1" | "h6" | "h24" | "liq" | "mc" | "ath" | "visita" | "fiab" | "muerte";
const COLS: [Col, string][] = [["precio", "Precio"], ["edad", "Edad"], ["txns", "Txns"], ["volw", "Volumen"], ["presion", "Compras/ventas"], ["m5", "5m"], ["h1", "1h"], ["h6", "6h"], ["h24", "24h"], ["liq", "Liquidez"], ["mc", "MC"], ["ath", "ATH"], ["visita", "Desde tu visita"], ["fiab", "Fiabilidad"], ["muerte", "Muerte"]];
const DEFAULT_COLS: Col[] = ["precio", "edad", "txns", "volw", "presion", "m5", "h1", "h6", "h24", "liq", "mc", "ath", "fiab"];
/** Color de calor para un % de cambio (verde o rojo más intenso cuanto mayor). */
const heat = (v: number | null | undefined) => {
  if (v == null) return undefined;
  const a = Math.min(0.45, Math.abs(v) / 200 + 0.04);
  return { background: v >= 0 ? `rgba(34,197,94,${a})` : `rgba(239,68,68,${a})` };
};
const SORT_KEY = "memecoin-tracker-orden";

export default function Home() {
  const { state, markets, addToken, update, previousVisit, catchUp, replaceState } = useApp();
  const [mint, setMint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>(() => {
    try { return JSON.parse(localStorage.getItem(SORT_KEY) ?? "") ; } catch { return { key: "anadida", dir: -1 }; }
  });
  const [view, setView] = useState<"tarjetas" | "tabla">(() => (localStorage.getItem("memecoin-tracker-vista") as "tabla") ?? "tarjetas");
  useEffect(() => { localStorage.setItem("memecoin-tracker-vista", view); }, [view]);
  const [win, setWin] = useState<Win>(() => (localStorage.getItem("memecoin-tracker-franja") as Win) ?? "h24");
  useEffect(() => { localStorage.setItem("memecoin-tracker-franja", win); }, [win]);
  const [cols, setCols] = useState<Col[]>(() => { try { return JSON.parse(localStorage.getItem("memecoin-tracker-columnas") ?? "") as Col[]; } catch { return DEFAULT_COLS; } });
  useEffect(() => { localStorage.setItem("memecoin-tracker-columnas", JSON.stringify(cols)); }, [cols]);
  const [colsOpen, setColsOpen] = useState(false);
  const show = (c: Col) => cols.includes(c);
  const [rpcUrl, setRpcUrl] = useState(getOwnRpc());
  const [rpcSaved, setRpcSaved] = useState(false);
  const [filter, setFilter] = useState<string>("todas");
  useEffect(() => { localStorage.setItem(SORT_KEY, JSON.stringify(sort)); }, [sort]);
  const by = (key: SortKey) => setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : key === "nombre" || key === "edad" ? 1 : -1 }));
  const navigate = useNavigate();
  // Velas diarias en segundo plano para tener el ATH desde el lanzamiento de cada moneda.
  const { syncDaily } = useApp();
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const t of Object.values(state.tokens)) {
        if (!alive) return;
        if (t.pairAddress && !(state.daily?.[t.mint]?.length)) await syncDaily(t.mint).catch(() => undefined);
      }
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Object.keys(state.tokens).length]);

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

  const [, rerender] = useState(0);
  function download() {
    downloadBackup(exportState(state));
    markExported();
    rerender((x) => x + 1);
  }

  async function restore(file: File) {
    try {
      const s = importState(await file.text());
      if (confirm("Esto sustituye todo lo guardado en este navegador por la copia (lo de ahora se guarda antes en una copia automática). ¿Seguir?")) await replaceState(s);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  const rows = Object.values(state.tokens)
    .filter((t) => filter === "todas" || (filter.startsWith("lista:") ? state.lists?.[filter.slice(6)]?.mints.includes(t.mint) : filter === "activas" ? t.active : t.phase === filter))
    .map((t) => {
      const m = markets.get(t.mint);
      const h = state.history[t.mint] ?? [];
      const then = previousVisit ? pointAt(h, previousVisit) : null;
      const mcNow = m?.marketCapUsd ?? lastKnown(h, 3);
      const change = then?.[3] && mcNow ? ((mcNow - then[3]) / then[3]) * 100 : null;
      const check = m ? checkToken(t, m, null) : null;
      const bw = m?.extra?.byWindow?.[win];
      const txns = bw?.buys != null && bw?.sells != null ? bw.buys + bw.sells : win === "h24" && m?.buys24h != null && m?.sells24h != null ? m.buys24h + m.sells24h : null;
      const presion = bw?.buys != null && txns ? (bw.buys / txns) * 100 : null;
      const death = deathMeter(m, h, state.daily?.[t.mint] ?? []);
      const ath = athOf(state, t.mint, m);
      const v: Record<SortKey, number | string | null> = {
        nombre: (t.symbol ?? t.mint).toLowerCase(), mc: mcNow, liq: m?.liquidityUsd ?? lastKnown(h, 4), vol: m?.volume24hUsd ?? lastKnown(h, 5),
        m5: m?.change?.m5 ?? null, h1: m?.change?.h1 ?? null, h24: m?.change?.h24 ?? null, visita: change,
        edad: t.pairCreatedAt ? Date.now() - t.pairCreatedAt : null, fiab: check?.score ?? null, anadida: t.addedAt,
        precio: m?.priceUsd ?? null, h6: m?.change?.h6 ?? null, txns, volw: bw?.vol ?? (win === "h24" ? m?.volume24hUsd ?? null : null), presion, muerte: death.score, ath: ath?.fromPct ?? null,
      };
      return { t, m, mcNow, change, check, v, bw, death, ath };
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
        {listsOf(state).length > 0 && (
          <div className="seg">
            {listsOf(state).map((l) => (
              <button key={l.id} className={filter === `lista:${l.id}` ? "on" : ""} onClick={() => setFilter(filter === `lista:${l.id}` ? "todas" : `lista:${l.id}`)}>
                <span className="ldot" style={{ background: l.color }} /> {l.name} ({l.mints.length})
              </button>
            ))}
          </div>
        )}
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
            <option value="txns:-1">Más operaciones (franja)</option>
            <option value="presion:-1">Más presión compradora</option>
            <option value="muerte:1">Más viva</option>
            <option value="nombre:1">Nombre</option>
          </select>
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="muted">{Object.keys(state.tokens).length ? "Ninguna moneda con este filtro." : "Aún no sigues ninguna. Pega un contrato arriba."}</p>
      ) : view === "tarjetas" ? (
        <div className="cards">
          {rows.map(({ t, m, mcNow, change, check, v, ath }) => {
            const h = (state.history[t.mint] ?? []).filter((p) => p[0] > Date.now() - 24 * 3600_000 && p[3] != null).map((p) => p[3] as number);
            const spark = h.length >= 2 ? h : (state.daily?.[t.mint] ?? []).slice(-14).map((d) => d.avgMc ?? 0);
            const ch24 = m?.change?.h24 ?? null;
            return (
              <Link key={t.mint} to={`/token/${t.mint}`} className={`coincard ${t.active ? "" : "off"} ${ch24 == null ? "" : ch24 >= 0 ? "win" : "loss"}`}
                style={t.headerUrl ? { ["--banner" as string]: `url("${t.headerUrl}")` } : undefined}>
                <div className={`cc-banner ${t.headerUrl ? "has" : ""}`} />
                <div className="cc-top">
                  <TokenAvatar t={t} size="md" />
                  <div className="cc-name"><b>{t.symbol ?? shortAddr(t.mint)} <ListDots mint={t.mint} /></b><span className="muted small">{t.name}</span></div>
                  {check && <ScoreBadge r={check} />}
                </div>
                {(() => { const d = deathMeter(m, state.history[t.mint] ?? [], state.daily?.[t.mint] ?? []); return d.level !== "viva" || state.graves?.[t.mint] ? <span className={`deathbadge ${state.graves?.[t.mint] ? "muerta" : d.level}`}>{state.graves?.[t.mint] ? "⚰ En el cementerio" : d.level === "muerta" ? "⚰ Muerta" : d.level === "agonizando" ? "Agonizando" : "Enferma"} · {d.score}</span> : null; })()}
                {(() => { const ws = new Set((state.walletHits?.[t.mint] ?? []).filter((h) => state.wallets?.[h.wallet] && h.kind === "buy").map((h) => h.wallet)); return ws.size ? <span className="kolbadge">★ {ws.size} {ws.size === 1 ? "wallet seguida ha comprado" : "wallets seguidas han comprado"}</span> : null; })()}
                {state.notes?.[t.mint] && <span className="muted small cc-note">📝 {state.notes[t.mint].slice(0, 80)}</span>}
                <div className="cc-mc"><AnimatedNumber value={mcNow} format={usd} /></div>
                {ath && (
                  <div className="cc-ath">
                    <span>ATH <b>{usd(ath.mc)}</b></span>
                    <div className="ath-bar"><i style={{ width: `${Math.max(2, Math.min(100, 100 + (ath.fromPct ?? 0)))}%` }} /></div>
                    <span className={ath.fromPct != null && ath.fromPct > -1 ? "up" : "down"}>{ath.fromPct != null && ath.fromPct > -1 ? "🔥 en ATH" : signedPct(ath.fromPct)}</span>
                  </div>
                )}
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
        <>
        <div className="rank-tools">
          <div className="seg">
            {(Object.keys(WIN_LABEL) as Win[]).map((w) => <button key={w} className={win === w ? "on" : ""} onClick={() => setWin(w)}>{WIN_LABEL[w]}</button>)}
          </div>
          <span className="muted small">Txns, volumen y compras/ventas de las últimas {WIN_LABEL[win].toLowerCase()}</span>
          <button className="secondary small-btn" onClick={() => setColsOpen(!colsOpen)}>Columnas</button>
        </div>
        {colsOpen && (
          <div className="jchoices col-choices">
            {COLS.map(([c, l]) => <button key={c} className={`chip ${show(c) ? "on" : ""}`} onClick={() => setCols(show(c) ? cols.filter((x) => x !== c) : COLS.map(([k]) => k).filter((k) => k === c || cols.includes(k)))}>{l}</button>)}
            <button className="chip" onClick={() => setCols(DEFAULT_COLS)}>Por defecto</button>
          </div>
        )}
        <div className="rank-wrap">
        <table className="coins rank">
          <thead>
            <tr>
              <th>#</th>
              <Th k="nombre">Moneda</Th>
              {show("precio") && <Th k="precio">Precio</Th>}
              {show("edad") && <Th k="edad" title="Edad del par">Edad</Th>}
              {show("txns") && <Th k="txns">Txns</Th>}
              {show("volw") && <Th k="volw">Volumen</Th>}
              {show("presion") && <Th k="presion" title="% de compras sobre el total de operaciones">Compras/ventas</Th>}
              {show("m5") && <Th k="m5">5m</Th>}
              {show("h1") && <Th k="h1">1h</Th>}
              {show("h6") && <Th k="h6">6h</Th>}
              {show("h24") && <Th k="h24">24h</Th>}
              {show("liq") && <Th k="liq">Liquidez</Th>}
              {show("mc") && <Th k="mc">MC</Th>}
              {show("ath") && <Th k="ath" title="Máximo histórico de MC y distancia desde él">ATH</Th>}
              {show("visita") && <Th k="visita">Desde tu visita</Th>}
              {show("fiab") && <Th k="fiab" title="Nota del chequeo rápido (sin velas). Entra en la moneda para el chequeo completo.">Fiabilidad</Th>}
              {show("muerte") && <Th k="muerte" title="Medidor de muerte (0 viva, 100 muerta)">Muerte</Th>}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ t, m, mcNow, change, check, v, bw, death, ath }, idx) => (
              <tr key={t.mint} className={t.active ? "" : "muted"} onClick={() => navigate(`/token/${t.mint}`)} style={{ cursor: "pointer" }}>
                <td className="muted">#{idx + 1}</td>
                <td>
                  <Link to={`/token/${t.mint}`} className="coin"><TokenAvatar t={t} size="sm" /><b>{t.symbol ?? shortAddr(t.mint)}</b> <ListDots mint={t.mint} /></Link>
                  <div className="muted small">{t.name} · {PROTOCOL_LABEL[t.protocol]} · {t.phase === "migrada" ? "Migrated" : t.phase === "curva" ? "Curva" : "—"}{t.active ? "" : " · parado"}</div>
                </td>
                {show("precio") && <td className="mono">{m?.priceUsd != null ? price(m.priceUsd) : "—"}</td>}
                {show("edad") && <td>{ago(t.pairCreatedAt).replace("hace ", "")}</td>}
                {show("txns") && <td>{v.txns != null ? (v.txns as number).toLocaleString("es-ES") : "—"}</td>}
                {show("volw") && <td>{usd(v.volw as number | null)}</td>}
                {show("presion") && <td>{bw?.buys != null && bw?.sells != null ? (
                  <div className="mini-split" title={`${bw.buys} compras / ${bw.sells} ventas`}>
                    <span className="small"><span className="up">{bw.buys}</span> / <span className="down">{bw.sells}</span></span>
                    <div className="split-bar"><i className="up" style={{ width: `${v.presion}%` }} /><i className="down" style={{ width: `${100 - (v.presion as number)}%` }} /></div>
                  </div>) : "—"}</td>}
                {show("m5") && <td className="heat" style={heat(m?.change?.m5)}>{signedPct(m?.change?.m5)}</td>}
                {show("h1") && <td className="heat" style={heat(m?.change?.h1)}>{signedPct(m?.change?.h1)}</td>}
                {show("h6") && <td className="heat" style={heat(m?.change?.h6)}>{signedPct(m?.change?.h6)}</td>}
                {show("h24") && <td className="heat" style={heat(m?.change?.h24)}>{signedPct(m?.change?.h24)}</td>}
                {show("liq") && <td>{usd(v.liq as number | null)}</td>}
                {show("mc") && <td><AnimatedNumber value={mcNow} format={usd} /></td>}
                {show("ath") && <td>{ath ? <div className="ath-cell"><b>{usd(ath.mc)}</b><span className={ath.fromPct != null && ath.fromPct > -1 ? "up" : "down"}>{ath.fromPct != null && ath.fromPct > -1 ? "en ATH" : signedPct(ath.fromPct)}</span></div> : "—"}</td>}
                {show("visita") && <td className={change == null ? "" : change >= 0 ? "up" : "down"}><b>{signedPct(change)}</b></td>}
                {show("fiab") && <td>{check ? <ScoreBadge r={check} /> : "—"}</td>}
                {show("muerte") && <td><span className={`lvl ${state.graves?.[t.mint] ? "muerta" : death.level}`}>{state.graves?.[t.mint] ? "⚰ " : ""}{death.score}</span></td>}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        </>
      )}

      <h2>Copia de seguridad</h2>
      <p className="muted small">
        Tus monedas, el historial y la práctica se guardan solo en este navegador ({storageUsedKb()} KB). La app hace una copia automática cada hora
        (también en este navegador). Si borras los datos del navegador se pierden todas: descarga una copia de vez en cuando. La copia descargada también sirve
        para pasar tus datos a otro dispositivo. Última descargada: <b>{lastExportAt() ? new Date(lastExportAt()!).toLocaleDateString("es-ES") : "nunca"}</b>.
      </p>
      <div className="row">
        <button className="secondary" onClick={download}>Descargar copia</button>
        <button className="secondary" onClick={() => fileRef.current?.click()}>Restaurar copia</button>
        <input ref={fileRef} type="file" accept="application/json" hidden onChange={(e) => e.target.files?.[0] && restore(e.target.files[0])} />
      </div>
      <details className="card backups">
        <summary>Copias automáticas</summary>
        <BackupList />
      </details>

      <h2>Ajustes</h2>
      <div className="card stack">
        <b>Avisos (solo con la app abierta)</b>
        {(() => {
          const pr = state.alertPrefs ?? DEFAULT_PREFS;
          const set = (k: keyof typeof pr, v: boolean) => update((s) => ({ ...s, alertPrefs: { ...(s.alertPrefs ?? DEFAULT_PREFS), [k]: v } }));
          return (
            <div className="prefs">
              <label><input type="checkbox" checked={pr.sound} onChange={(e) => set("sound", e.target.checked)} /> Sonido</label>
              <label><input type="checkbox" checked={pr.volSpike} onChange={(e) => set("volSpike", e.target.checked)} /> Avisar si el volumen de 5 min se dispara (3x lo normal)</label>
              <label><input type="checkbox" checked={pr.browser} onChange={async (e) => {
                const on = e.target.checked;
                if (on && "Notification" in window && Notification.permission !== "granted") {
                  const r = await Notification.requestPermission();
                  if (r !== "granted") return;
                }
                set("browser", on);
              }} /> Notificaciones del navegador (aunque estés en otra pestaña)</label>
              <span className="muted small">Los avisos de precio se crean haciendo clic en el gráfico de una moneda → «Avisarme».</span>
            </div>
          );
        })()}
      </div>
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
