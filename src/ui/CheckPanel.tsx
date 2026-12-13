import { useState } from "react";
import { useApp } from "../core/AppContext";
import { checkToken, VERDICT_TEXT, type CheckResult } from "../core/check";
import { candlesCached } from "../core/gecko";
import type { Token } from "../core/types";
import type { OnchainSnapshot } from "../core/solana";
import type { PoolStats } from "../core/pool";
import type { Trade } from "../core/trades";
import type { FeeEstimate } from "../core/fees";

const ICON = { pasa: "✓", aviso: "!", falla: "✕", bonus: "+", sin_dato: "?" } as const;

export function ScoreBadge({ r, onClick }: { r: CheckResult; onClick?: () => void }) {
  return (
    <span className={`score ${r.verdict}`} onClick={onClick} title={`${VERDICT_TEXT[r.verdict]} · ${r.measured} de ${r.total} puntos medidos`}>
      {r.verdict === "descartar" ? "✕" : r.score}
    </span>
  );
}

/** Botón de chequeo y resultado detallado en la ficha. */
export default function CheckPanel({ token, onchain, pool, trades, fees }: { token: Token; onchain: OnchainSnapshot | null; pool: PoolStats | null; trades: Trade[]; fees: FeeEstimate | null }) {
  const { refresh, markets } = useApp();
  const [r, setR] = useState<CheckResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setNote(null);
    const fresh = await refresh().catch(() => null);
    const m = fresh?.get(token.mint) ?? markets.get(token.mint);
    let candles = null;
    if (token.pairAddress) {
      try {
        candles = await candlesCached(token.pairAddress, "5m");
      } catch (e) {
        setNote(`No se pudieron leer las velas (${e instanceof Error ? e.message : e}); el resto del chequeo sí se hizo.`);
      }
    }
    setR(checkToken(token, m, candles, Date.now(), onchain, pool, trades, fees));
    setBusy(false);
  }

  const groups = r ? (["falla", "aviso", "bonus", "pasa", "sin_dato"] as const).map((s) => [s, r.items.filter((i) => i.status === s)] as const) : [];
  const LABEL = { falla: "Fallan", aviso: "Avisos", bonus: "A favor", pasa: "Pasan", sin_dato: "No medibles gratis" };

  return (
    <section className="checkpanel">
      <div className="checkpanel-head">
        <div>
          <h2>Fiabilidad</h2>
          <p className="muted small">Comprueba la moneda con las reglas del vault que se pueden medir con DexScreener y las velas. No sustituye tu análisis.</p>
        </div>
        <button onClick={run} disabled={busy}>{busy ? "Checkeando…" : r ? "Volver a checkear" : "Checkear fiabilidad"}</button>
      </div>
      {r && (
        <>
          <div className={`verdictbox ${r.verdict}`}>
            <div className="ring" style={{ ["--p" as string]: `${r.score}` }}><span>{r.score}</span></div>
            <div>
              <div className="verdict-title">{VERDICT_TEXT[r.verdict]}</div>
              <div className="muted small">
                {r.measured} de {r.total} comprobaciones medidas. {r.items.some((i) => i.rule === "R02" && i.status !== "sin_dato") ? "Incluye authorities y holders leídos de la blockchain. Dev y bundles no se pueden medir gratis: la nota máxima es 95." : "No se pudieron leer authorities ni holders: la nota máxima es 80."}
              </div>
            </div>
          </div>
          {note && <p className="muted small">{note}</p>}
          <div className="checklist">
            {groups.filter(([, list]) => list.length).map(([s, list]) => (
              <div key={s}>
                <div className="checkgroup">{LABEL[s]}</div>
                {list.map((i) => (
                  <div key={i.rule + i.title} className={`checkitem ${i.status}`}>
                    <span className="ci-icon">{ICON[i.status]}</span>
                    <div>
                      <b>{i.title}</b> <span className="muted small">{i.rule !== "—" ? i.rule : ""}{i.veto && i.status === "falla" ? " · veto" : ""}</span>
                      <div className="small">{i.detail}</div>
                    </div>
                    {(i.status === "falla" || i.status === "aviso") && i.points > 0 && !i.veto && <span className="ci-pts down">−{i.points}</span>}
                    {i.status === "bonus" && <span className="ci-pts up">+{i.points}</span>}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
