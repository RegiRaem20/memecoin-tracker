import { useState } from "react";
import { useApp } from "../core/AppContext";
import { emojiOf, NARRATIVES, narrativesOf } from "../core/narratives";

/** Narrativas de una moneda, editables. */
export default function NarrativeChips({ mint }: { mint: string }) {
  const { state, update } = useApp();
  const [edit, setEdit] = useState(false);
  const [custom, setCustom] = useState("");
  const cur = narrativesOf(state, mint);
  const auto = !state.narratives?.[mint];
  const all = [...new Set([...NARRATIVES.map((n) => n.name), ...Object.values(state.narratives ?? {}).flat()])];
  const set = (list: string[]) => update((s) => ({ ...s, narratives: { ...(s.narratives ?? {}), [mint]: list } }));
  return (
    <div className="narr">
      {cur.map((n) => <span key={n} className="narr-chip">{emojiOf(n)} {n}</span>)}
      {!cur.length && <span className="muted small">Sin narrativa</span>}
      {auto && cur.length > 0 && <span className="muted small">(detectada)</span>}
      <button className="link small" onClick={() => setEdit(!edit)}>{edit ? "Listo" : "Editar narrativa"}</button>
      {edit && (
        <div className="narr-edit">
          {all.map((n) => <button key={n} className={`chip ${cur.includes(n) ? "on" : ""}`} onClick={() => set(cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n])}>{emojiOf(n)} {n}</button>)}
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (custom.trim()) { set([...cur, custom.trim()]); setCustom(""); } }}>
            <input placeholder="Otra narrativa (p. ej. «Vamp de X»)" value={custom} onChange={(e) => setCustom(e.target.value)} />
            <button className="secondary">Añadir</button>
          </form>
        </div>
      )}
    </div>
  );
}
