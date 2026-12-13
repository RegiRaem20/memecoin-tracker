import { useState } from "react";
import { useApp } from "../core/AppContext";
import type { AppState, WatchList } from "../core/types";

export const LIST_COLORS = ["#fbbf24", "#22c55e", "#38bdf8", "#a78bfa", "#f472b6", "#f97316", "#ef4444"];

export function listsOf(s: AppState): WatchList[] {
  return Object.values(s.lists ?? {});
}

export function createList(s: AppState, name: string): [AppState, string] {
  const id = `l${Date.now().toString(36)}`;
  const color = LIST_COLORS[Object.keys(s.lists ?? {}).length % LIST_COLORS.length];
  return [{ ...s, lists: { ...(s.lists ?? {}), [id]: { id, name, color, mints: [] } } }, id];
}

export function toggleInList(s: AppState, id: string, mint: string): AppState {
  const l = s.lists?.[id];
  if (!l) return s;
  const mints = l.mints.includes(mint) ? l.mints.filter((x) => x !== mint) : [...l.mints, mint];
  return { ...s, lists: { ...s.lists, [id]: { ...l, mints } } };
}

/** Puntos de color de las listas en las que está una moneda. */
export function ListDots({ mint }: { mint: string }) {
  const { state } = useApp();
  const ls = listsOf(state).filter((l) => l.mints.includes(mint));
  if (!ls.length) return null;
  return <span className="ldots">{ls.map((l) => <i key={l.id} style={{ background: l.color }} title={l.name} />)}</span>;
}

/** Botón «Listas» de la ficha, con la nota de la moneda. */
export function ListPicker({ mint }: { mint: string }) {
  const { state, update } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const ls = listsOf(state);
  const inAny = ls.some((l) => l.mints.includes(mint));
  const note = state.notes?.[mint] ?? "";
  return (
    <div className="lpick-wrap">
      <button className={`secondary ${inAny ? "starred" : ""}`} onClick={() => setOpen(!open)}>{inAny ? "★" : "☆"} Listas y nota</button>
      {open && (
        <div className="lpick">
          {ls.map((l) => (
            <label key={l.id} className="lpick-row">
              <input type="checkbox" checked={l.mints.includes(mint)} onChange={() => update((s) => toggleInList(s, l.id, mint))} />
              <i style={{ background: l.color }} /> {l.name} <span className="muted small">({l.mints.length})</span>
            </label>
          ))}
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; update((s) => { const [s2, id] = createList(s, name.trim()); return toggleInList(s2, id, mint); }); setName(""); }}>
            <input placeholder="Nueva lista (p. ej. «Favoritas»)" value={name} onChange={(e) => setName(e.target.value)} />
            <button>Crear</button>
          </form>
          <textarea placeholder="Nota sobre esta moneda: narrativa, dev, por qué la sigues…" value={note}
            onChange={(e) => update((s) => ({ ...s, notes: { ...(s.notes ?? {}), [mint]: e.target.value } }))} />
        </div>
      )}
    </div>
  );
}
