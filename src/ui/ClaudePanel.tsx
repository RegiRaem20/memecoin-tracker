import { useState } from "react";
import { useApp } from "../core/AppContext";
import { candlesCached, type Candle } from "../core/gecko";
import { buildTaPrompt, type TaInput } from "../core/claudeTa";
import { ago, usd } from "../lib/format";

/** Markdown mínimo (títulos, listas, negritas) sin HTML. */
function Md({ text }: { text: string }) {
  const inline = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") && p.endsWith("**") ? <b key={i}>{p.slice(2, -2)}</b> : p));
  return (
    <div className="md">
      {text.split("\n").map((l, i) => {
        const t = l.trim();
        if (!t) return <div key={i} className="md-gap" />;
        if (/^#{1,4}\s/.test(t)) return <h4 key={i}>{inline(t.replace(/^#+\s*/, ""))}</h4>;
        if (/^[-*•]\s/.test(t)) return <div key={i} className="md-li">• {inline(t.replace(/^[-*•]\s*/, ""))}</div>;
        return <p key={i}>{inline(t)}</p>;
      })}
    </div>
  );
}

type Base = Omit<TaInput, "tf" | "previous">;

export default function ClaudePanel({ mint, pool, base }: { mint: string; pool: string | null; base: Base }) {
  const { state, update } = useApp();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [paste, setPaste] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const list = [...(state.analyses?.[mint] ?? [])].sort((a, b) => b.at - a.at);
  const latest = list[0];

  async function prepare() {
    setBusy(true); setMsg(null);
    const tf: TaInput["tf"] = [];
    if (pool) {
      for (const [label, t, max] of [["1 hora", "1h", 120], ["15 minutos", "15m", 120], ["5 minutos", "5m", 150]] as const) {
        let c: Candle[] = [];
        try { c = await candlesCached(pool, t, 120_000); } catch { /* sin velas de esa temporalidad */ }
        tf.push({ label, candles: c, max });
      }
    }
    const text = buildTaPrompt({ ...base, tf, previous: latest ? { at: latest.at, mcAt: latest.mcAt, text: latest.text } : null });
    try {
      await navigator.clipboard.writeText(text);
      setMsg(`Copiado (${Math.round(text.length / 1000)}K caracteres). Pégalo en Claude con Ctrl+V y luego trae aquí su respuesta.`);
    } catch {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: "text/markdown" }));
      a.download = `analisis-${base.symbol}.md`;
      a.click();
      setMsg("Tu navegador no dejó copiar: lo he descargado como archivo. Adjúntalo en Claude.");
    }
    window.open("https://claude.ai/new", "_blank", "noopener");
    setBusy(false);
  }

  function save() {
    if (!paste.trim()) return;
    const a = { id: `c${Date.now().toString(36)}`, at: Date.now(), mcAt: base.mcNow, text: paste.trim() };
    update((s) => ({ ...s, analyses: { ...(s.analyses ?? {}), [mint]: [...(s.analyses?.[mint] ?? []), a].slice(-20) } }));
    setPaste(""); setOpen(a.id);
  }
  const remove = (id: string) => update((s) => ({ ...s, analyses: { ...(s.analyses ?? {}), [mint]: (s.analyses?.[mint] ?? []).filter((x) => x.id !== id) } }));
  const verdict = (t: string) => t.match(/veredicto[^\n]*?:\s*\**\s*([^\n]+)/i)?.[1]?.replace(/\*+/g, "").slice(0, 120) ?? null;

  return (
    <section className="claudepanel">
      <div className="ta-head">
        <div>
          <span className="eyebrow">Análisis técnico especializado · Claude</span>
          <h2>✳ Análisis de Claude</h2>
        </div>
        <button onClick={prepare} disabled={busy}>{busy ? "Preparando velas…" : "Preparar y abrir Claude"}</button>
      </div>
      <p className="muted small">
        Gratis: la app junta velas de 1 h, 15 m y 5 m, indicadores, niveles, ATH, order flow, chequeo y tu análisis anterior en un prompt de analista experto. Lo copia y abre claude.ai.
        Pega la respuesta abajo para guardarla y ver después si acertó.
      </p>
      {msg && <p className="small up">{msg}</p>}
      <div className="claude-paste">
        <textarea placeholder="Pega aquí la respuesta de Claude…" value={paste} onChange={(e) => setPaste(e.target.value)} />
        <button className="secondary" onClick={save} disabled={!paste.trim()}>Guardar análisis</button>
      </div>
      {list.map((a) => {
        const ch = a.mcAt && base.mcNow ? ((base.mcNow - a.mcAt) / a.mcAt) * 100 : null;
        const isOpen = open === a.id || (open == null && a === latest);
        return (
          <div key={a.id} className={`claude-item ${isOpen ? "open" : ""}`}>
            <div className="claude-head" onClick={() => setOpen(isOpen ? "" : a.id)}>
              <b>{ago(a.at)}</b>
              <span className="muted small">MC entonces {usd(a.mcAt)} → ahora {usd(base.mcNow)} {ch != null && <b className={ch >= 0 ? "up" : "down"}>({ch > 0 ? "+" : ""}{ch.toFixed(1)}%)</b>}</span>
              {verdict(a.text) && <span className="claude-verdict">{verdict(a.text)}</span>}
              <span className="grow" />
              <button className="link" onClick={(e) => { e.stopPropagation(); remove(a.id); }}>Borrar</button>
            </div>
            {isOpen && <Md text={a.text} />}
          </div>
        );
      })}
    </section>
  );
}
