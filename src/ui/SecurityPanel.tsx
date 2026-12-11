import type { OnchainSnapshot } from "../core/solana";
import type { OnchainPoint } from "../core/types";
import { shortAddr } from "../lib/format";
import Sparkline from "./Sparkline";

const pc = (n: number) => `${n.toLocaleString("es-ES", { maximumFractionDigits: 1 })}%`;

/** Authorities, mayores holders y evolución de la concentración. */
export default function SecurityPanel({ oc, history, error, loading, onReload }: {
  oc: OnchainSnapshot | null; history: OnchainPoint[]; error: string | null; loading: boolean; onReload: () => void;
}) {
  const evo = history.map((h) => h.top10Pct);
  const first = history[0];
  const delta = oc && first ? oc.top10Pct - first.top10Pct : null;
  return (
    <section className="secpanel">
      <div className="ta-head">
        <div>
          <span className="eyebrow">Seguridad on-chain · RPC pública de Solana</span>
          <h2>Seguridad y holders</h2>
        </div>
        <button className="secondary" onClick={onReload} disabled={loading}>{loading ? "Leyendo…" : "Volver a leer"}</button>
      </div>
      {error && !oc && <p className="error small">No se pudo leer la blockchain: {error}. Puedes poner tu propia RPC gratuita en Ajustes (abajo del inicio).</p>}
      {!oc && !error && <p className="muted small">Leyendo authorities y holders…</p>}
      {oc && (
        <>
          <div className="sec-badges">
            <span className={`secb ${oc.mintAuthority ? "bad" : "ok"}`}>{oc.mintAuthority ? "✕ Mint authority activa" : "✓ Mint authority revocada"}</span>
            <span className={`secb ${oc.freezeAuthority ? "bad" : "ok"}`}>{oc.freezeAuthority ? "✕ Freeze authority activa" : "✓ Freeze authority revocada"}</span>
            <span className={`secb ${oc.top10Pct > 50 ? "bad" : oc.top10Pct > 30 ? "warn" : "ok"}`}>Top 10: {pc(oc.top10Pct)}</span>
            <span className={`secb ${oc.top1Pct > 10 ? "bad" : oc.top1Pct > 5 ? "warn" : "ok"}`}>Mayor wallet: {pc(oc.top1Pct)}</span>
            {oc.isToken2022 && <span className="secb warn">Token-2022 (revisa extensiones)</span>}
          </div>
          <div className="sec-grid">
            <div className="holders">
              {oc.holders.slice(0, 12).map((h, i) => (
                <div key={h.account} className={`holder ${h.label ? "pool" : ""}`}>
                  <span className="muted small">{i + 1}</span>
                  <a className="mono small" href={`https://solscan.io/account/${h.owner ?? h.account}`} target="_blank" rel="noreferrer">{h.label ?? shortAddr(h.owner ?? h.account)}</a>
                  <div className="hbar"><i style={{ width: `${Math.min(100, h.pct * 2)}%` }} /></div>
                  <b className="small">{pc(h.pct)}</b>
                </div>
              ))}
            </div>
            <div className="sec-evo">
              <span className="muted small">Concentración del top 10 en el tiempo ({history.length} lecturas)</span>
              <Sparkline values={evo} width={300} height={70} />
              {delta != null && history.length > 1 && (
                <span className={`small ${delta > 0 ? "down" : "up"}`}>
                  {delta > 0 ? "Se está concentrando" : delta < 0 ? "Se está repartiendo" : "Sin cambios"} ({delta > 0 ? "+" : ""}{delta.toLocaleString("es-ES", { maximumFractionDigits: 1 })} puntos desde la primera lectura)
                </span>
              )}
              <span className="muted small">Se guarda una lectura cada 10 minutos mientras tienes la ficha abierta. No cuenta la cuenta de liquidez ni la curva.</span>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
