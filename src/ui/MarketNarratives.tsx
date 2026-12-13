import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useApp } from "../core/AppContext";
import { geckoFetch } from "../core/gecko";
import { detectNarratives, emojiOf } from "../core/narratives";
import { signedPct, usd } from "../lib/format";

interface Hot { mint: string; symbol: string; name: string; mc: number | null; h24: number | null; vol: number | null; narr: string[] }

// deno-lint-ignore no-explicit-any
export function parseTrending(body: any): Hot[] {
  // deno-lint-ignore no-explicit-any
  return (body?.data ?? []).map((p: any) => {
    const a = p.attributes ?? {};
    const pair = String(a.name ?? "");
    const symbol = pair.split("/")[0].trim();
    const mint = String(p.relationships?.base_token?.data?.id ?? "").replace(/^solana_/, "");
    return {
      mint, symbol, name: symbol,
      mc: a.market_cap_usd != null ? +a.market_cap_usd : a.fdv_usd != null ? +a.fdv_usd : null,
      h24: a.price_change_percentage?.h24 != null ? +a.price_change_percentage.h24 : null,
      vol: a.volume_usd?.h24 != null ? +a.volume_usd.h24 : null,
      narr: detectNarratives({ name: symbol, symbol }),
    };
  }).filter((x: Hot) => x.mint);
}

/** Narrativas calientes del mercado: pools en tendencia de GeckoTerminal (solo lectura, no añade nada solo). */
export default function MarketNarratives() {
  const { state, addToken } = useApp();
  const navigate = useNavigate();
  const [hot, setHot] = useState<Hot[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function load() {
    setBusy(true); setErr(null);
    try {
      const all: Hot[] = [];
      for (const page of [1, 2]) {
        const r = await geckoFetch(`https://api.geckoterminal.com/api/v2/networks/solana/trending_pools?page=${page}`);
        if (!r.ok) throw new Error(`GeckoTerminal respondió ${r.status}`);
        all.push(...parseTrending(await r.json()));
      }
      const seen = new Set<string>();
      setHot(all.filter((x) => (seen.has(x.mint) ? false : (seen.add(x.mint), true))));
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  const groups = new Map<string, Hot[]>();
  for (const h of hot ?? []) for (const n of h.narr.length ? h.narr : ["Sin narrativa clara"]) { if (!groups.has(n)) groups.set(n, []); groups.get(n)!.push(h); }
  const ranked = [...groups.entries()].filter(([n]) => n !== "Sin narrativa clara").sort((a, b) => b[1].length - a[1].length);
  const other = groups.get("Sin narrativa clara") ?? [];

  return (
    <section className="mkt-narr">
      <div className="ta-head">
        <div><span className="eyebrow">Mercado · GeckoTerminal trending</span><h2>Narrativas calientes ahora</h2></div>
        <button onClick={load} disabled={busy}>{busy ? "Cargando…" : hot ? "Actualizar" : "Ver narrativas del mercado"}</button>
      </div>
      <p className="muted small">Lee las ~40 pools en tendencia de Solana y las agrupa por narrativa según su nombre. Es solo para ver qué se mueve: no añade monedas ni opera. Si alguna te interesa, la sigues tú con «Seguir».</p>
      {err && <p className="error">{err}</p>}
      {hot && (
        <div className="narr-grid">
          {ranked.map(([n, list]) => {
            const v = list.map((x) => x.h24).filter((x): x is number => x != null);
            const avg = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
            return (
              <div key={n} className="narr-card">
                <div className="narr-top"><span className="narr-emoji">{emojiOf(n)}</span><div><b>{n}</b><span className="muted small">{list.length} en tendencia · media 24 h <b className={(avg ?? 0) >= 0 ? "up" : "down"}>{signedPct(avg)}</b></span></div></div>
                <div className="hot-list">
                  {list.slice(0, 6).map((h) => (
                    <div key={h.mint} className="hot-row">
                      <a href={`https://dexscreener.com/solana/${h.mint}`} target="_blank" rel="noreferrer"><b>{h.symbol}</b></a>
                      <span className="muted small">MC {usd(h.mc)}</span>
                      <span className={(h.h24 ?? 0) >= 0 ? "up" : "down"}>{signedPct(h.h24)}</span>
                      {state.tokens[h.mint] ? <span className="muted small">ya la sigues</span> :
                        <button className="link small" onClick={async () => { await addToken(h.mint).catch(() => undefined); navigate(`/token/${h.mint}`); }}>Seguir</button>}
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
          {other.length > 0 && <div className="narr-card"><div className="narr-top"><span className="narr-emoji">❔</span><div><b>Sin narrativa clara</b><span className="muted small">{other.length} en tendencia</span></div></div><div className="narr-coins">{other.slice(0, 12).map((h) => <a key={h.mint} className="narr-coin" href={`https://dexscreener.com/solana/${h.mint}`} target="_blank" rel="noreferrer">{h.symbol} <span className={(h.h24 ?? 0) >= 0 ? "up" : "down"}>{signedPct(h.h24)}</span></a>)}</div></div>}
        </div>
      )}
    </section>
  );
}
