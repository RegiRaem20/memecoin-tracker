import { useState } from "react";
import { Link } from "react-router-dom";
import type { Trade } from "../../supabase/functions/_shared/paper.ts";
import { useApp } from "../core/AppContext";
import { sol } from "../lib/format";
import Sparkline from "./Sparkline";
import TokenAvatar from "./TokenAvatar";

export const MISTAKES = [
  "Entré por FOMO", "Entré tarde", "Sin plan de salida", "No respeté el stop", "Vendí demasiado pronto",
  "Aguanté demasiado", "Tamaño demasiado grande", "Ignoré el chequeo", "Se parecía a una muerta", "Buena ejecución",
];

export const tradeKey = (t: Pick<Trade, "mint" | "openedAt">) => `${t.mint}|${t.openedAt}`;
const pctOf = (t: Trade) => (t.boughtSol ? (t.pnlSol / t.boughtSol) * 100 : 0);
const sp = (n: number) => `${n > 0 ? "+" : ""}${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;

function Group({ title, rows }: { title: string; rows: { label: string; n: number; win: number; pnl: number }[] }) {
  const max = Math.max(1e-9, ...rows.map((r) => Math.abs(r.pnl)));
  return (
    <div className="perf-group">
      <h3>{title}</h3>
      {rows.length === 0 ? <p className="muted small">Sin operaciones cerradas.</p> : rows.map((r) => (
        <div key={r.label} className="perf-row">
          <span>{r.label}</span>
          <span className="muted small">{r.n} op. · {Math.round((r.win / r.n) * 100)}% acierto</span>
          <div className="pbar"><i className={r.pnl >= 0 ? "up" : "down"} style={{ width: `${(Math.abs(r.pnl) / max) * 100}%` }} /></div>
          <b className={r.pnl >= 0 ? "up" : "down"}>{r.pnl > 0 ? "+" : ""}{sol(r.pnl)}</b>
        </div>
      ))}
    </div>
  );
}

function groupBy(trades: Trade[], key: (t: Trade) => string) {
  const g = new Map<string, { label: string; n: number; win: number; pnl: number }>();
  for (const t of trades) {
    const k = key(t);
    const x = g.get(k) ?? { label: k, n: 0, win: 0, pnl: 0 };
    x.n++; if (t.pnlSol > 0) x.win++; x.pnl += t.pnlSol;
    g.set(k, x);
  }
  return [...g.values()].sort((a, b) => b.pnl - a.pnl);
}

/** Panel de rendimiento: curva de capital, mejores y peores, por fase, por hora y por error. */
export default function Performance({ trades, start }: { trades: Trade[]; start: number }) {
  const { state, update } = useApp();
  const [open, setOpen] = useState<string | null>(null);
  const sorted = [...trades].sort((a, b) => a.closedAt.localeCompare(b.closedAt));
  let eq = start;
  const curve = [start, ...sorted.map((t) => (eq += t.pnlSol))];
  const wins = sorted.filter((t) => t.pnlSol > 0), losses = sorted.filter((t) => t.pnlSol <= 0);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const best = sorted.reduce<Trade | null>((a, t) => (!a || pctOf(t) > pctOf(a) ? t : a), null);
  const worst = sorted.reduce<Trade | null>((a, t) => (!a || pctOf(t) < pctOf(a) ? t : a), null);
  const grossWin = wins.reduce((a, t) => a + t.pnlSol, 0), grossLoss = -losses.reduce((a, t) => a + t.pnlSol, 0);
  const name = (mint: string) => state.tokens[mint]?.symbol ?? state.graves?.[mint]?.symbol ?? mint.slice(0, 4);
  const phase = (t: Trade) => ({ curva: "Curva", migrada: "Migrada", desconocida: "Desconocida" }[(state.prints?.[t.mint]?.phase ?? state.tokens[t.mint]?.phase ?? "desconocida") as "curva"] ?? "Desconocida");
  const hour = (t: Trade) => { const h = new Date(t.openedAt).getHours(); return h < 6 ? "Madrugada (0–6 h)" : h < 12 ? "Mañana (6–12 h)" : h < 18 ? "Tarde (12–18 h)" : "Noche (18–24 h)"; };
  const mistakesRows = MISTAKES.map((m) => {
    const ts = sorted.filter((t) => state.journal?.[tradeKey(t)]?.tags.includes(m));
    return { label: m, n: ts.length, win: ts.filter((t) => t.pnlSol > 0).length, pnl: ts.reduce((a, t) => a + t.pnlSol, 0) };
  }).filter((r) => r.n > 0).sort((a, b) => a.pnl - b.pnl);

  function setEntry(key: string, patch: { note?: string; tags?: string[] }) {
    update((s) => {
      const cur = s.journal?.[key] ?? { note: "", tags: [] };
      return { ...s, journal: { ...(s.journal ?? {}), [key]: { ...cur, ...patch } } };
    });
  }

  return (
    <>
      <h2>Rendimiento</h2>
      <section className="perf">
        <div className="perf-curve">
          <span className="eyebrow">Curva de capital (operaciones cerradas)</span>
          <Sparkline values={curve} width={560} height={110} />
        </div>
        <div className="perf-kpis">
          <div><span>% de acierto</span><b>{sorted.length ? `${Math.round((wins.length / sorted.length) * 100)}%` : "—"}</b></div>
          <div><span>Ganancia media</span><b className="up">{avg(wins.map(pctOf)) == null ? "—" : sp(avg(wins.map(pctOf))!)}</b></div>
          <div><span>Pérdida media</span><b className="down">{avg(losses.map(pctOf)) == null ? "—" : sp(avg(losses.map(pctOf))!)}</b></div>
          <div><span>Factor de beneficio</span><b>{grossLoss > 0 ? (grossWin / grossLoss).toLocaleString("es-ES", { maximumFractionDigits: 2 }) : wins.length ? "∞" : "—"}</b></div>
          <div><span>Mejor operación</span><b className={best && pctOf(best) < 0 ? "down" : "up"}>{best ? `${name(best.mint)} ${sp(pctOf(best))}` : "—"}</b></div>
          <div><span>Peor operación</span><b className={worst && pctOf(worst) >= 0 ? "up" : "down"}>{worst ? `${name(worst.mint)} ${sp(pctOf(worst))}` : "—"}</b></div>
        </div>
      </section>
      <div className="perf-groups">
        <Group title="Por fase al entrar" rows={groupBy(sorted, phase)} />
        <Group title="Por franja horaria" rows={groupBy(sorted, hour)} />
        <Group title="Por error del diario" rows={mistakesRows} />
      </div>

      <h2>Diario de operaciones</h2>
      <p className="muted small">Apunta en cada operación cerrada qué hiciste bien o mal. Los errores se suman en «Por error del diario» para que veas cuáles te cuestan más.</p>
      {sorted.length === 0 ? <p className="muted">Aún no has cerrado ninguna operación.</p> : (
        <div className="journal">
          {[...sorted].reverse().map((t) => {
            const key = tradeKey(t);
            const j = state.journal?.[key];
            const tk = state.tokens[t.mint];
            return (
              <div key={key} className={`jrow ${t.pnlSol >= 0 ? "win" : "loss"}`}>
                <div className="jhead" onClick={() => setOpen(open === key ? null : key)}>
                  <TokenAvatar t={tk ?? { symbol: name(t.mint), imageUrl: state.graves?.[t.mint]?.imageUrl ?? null }} size="sm" />
                  <Link to={`/token/${t.mint}`} onClick={(e) => e.stopPropagation()}><b>{name(t.mint)}</b></Link>
                  <span className="muted small">{new Date(t.openedAt).toLocaleString("es-ES", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} → {new Date(t.closedAt).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}</span>
                  <b className={t.pnlSol >= 0 ? "up" : "down"}>{sp(pctOf(t))} · {t.pnlSol > 0 ? "+" : ""}{sol(t.pnlSol)}</b>
                  <span className="jtags">{(j?.tags ?? []).map((x) => <span key={x} className={`jtag ${x === "Buena ejecución" ? "good" : ""}`}>{x}</span>)}</span>
                  <span className="muted small">{open === key ? "▲" : j?.note || j?.tags.length ? "editar ▼" : "añadir nota ▼"}</span>
                </div>
                {open === key && (
                  <div className="jedit">
                    <div className="jchoices">
                      {MISTAKES.map((m) => {
                        const on = j?.tags.includes(m) ?? false;
                        return <button key={m} type="button" className={`chip ${on ? "on" : ""}`} onClick={() => setEntry(key, { tags: on ? (j?.tags ?? []).filter((x) => x !== m) : [...(j?.tags ?? []), m] })}>{m}</button>;
                      })}
                    </div>
                    <textarea placeholder="¿Por qué entraste? ¿Qué harías distinto?" value={j?.note ?? ""} onChange={(e) => setEntry(key, { note: e.target.value })} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}
