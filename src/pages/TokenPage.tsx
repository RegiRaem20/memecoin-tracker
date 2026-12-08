import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { analyze } from "../lib/analyze";
import { ago, pct, TRACKING_LABEL, PHASE_LABEL, price, PROTOCOL_LABEL, shortAddr, STATUS_LABEL, usd, VERDICT_LABEL } from "../lib/format";
import { supabase } from "../lib/supabase";
import PracticePanel from "./PracticePanel";
import type { HoldersSummary, MarketData, MintInfo, RuleResult } from "../../supabase/functions/_shared/types.ts";

interface Snapshot {
  id: number;
  taken_at: string;
  phase: string | null;
  market: MarketData | null;
  mint_info: MintInfo | null;
  holders: HoldersSummary | null;
  rules: RuleResult[] | null;
  verdict: string | null;
  credits_used: number;
  errors: string[];
}

export default function TokenPage() {
  const { mint = "" } = useParams();
  const [snaps, setSnaps] = useState<Snapshot[]>([]);
  const [protocol, setProtocol] = useState<string | null>(null);
  const [tracking, setTracking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    const { data } = await supabase.from("snapshots").select("*").eq("mint", mint).order("taken_at", { ascending: false }).limit(50);
    setSnaps((data as Snapshot[]) ?? []);
    const { data: t } = await supabase.from("tokens").select("protocol,tracking").eq("mint", mint).maybeSingle();
    setProtocol(t?.protocol ?? null);
    setTracking(t?.tracking ?? null);
  }

  useEffect(() => {
    load();
  }, [mint]);

  async function refresh() {
    setBusy(true);
    setError(null);
    try {
      await analyze(mint);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function archive() {
    await supabase.from("tokens").update({ archived: true }).eq("mint", mint);
    history.back();
  }

  const s = snaps[0];
  if (!s) return <p className="muted">{busy ? "Analizando…" : "Sin datos todavía."}</p>;
  const m = s.market;

  return (
    <>
      <div className="header-row">
        <div>
          <h1>{m?.symbol ?? shortAddr(mint)} <span className="muted">{m?.name}</span></h1>
          <p className="muted small mono">{mint}</p>
        </div>
        <div className="actions">
          <button onClick={refresh} disabled={busy}>{busy ? "Analizando…" : "Actualizar"}</button>
          <button className="secondary" onClick={archive}>Dejar de seguir</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <p className="muted small">{TRACKING_LABEL[tracking ?? ""] ?? ""}</p>

      <div className={`verdict ${s.verdict}`}>
        <strong>{VERDICT_LABEL[s.verdict ?? ""] ?? "—"}</strong>
        <span className="small">
          {s.verdict === "pasa_vetos"
            ? "No hay motivos de descarte. La puntuación completa llega en la fase 2: pasar los vetos no es una señal de compra."
            : s.verdict === "desaprueba"
              ? "Al menos un veto falla."
              : "Faltan datos para algún veto."}
        </span>
      </div>

      <section className="grid">
        <Stat label="Market cap" value={usd(m?.marketCapUsd)} />
        <Stat label="Precio" value={price(m?.priceUsd)} />
        <Stat label="Liquidez" value={usd(m?.liquidityUsd)} />
        <Stat label="Volumen 24 h" value={usd(m?.volume24hUsd)} />
        <Stat label="Compras / ventas 24 h" value={m ? `${m.buys24h ?? "—"} / ${m.sells24h ?? "—"}` : "—"} />
        <Stat label="Edad del par" value={ago(m?.pairCreatedAt)} />
        <Stat label="Protocolo" value={PROTOCOL_LABEL[protocol ?? ""] ?? "—"} />
        <Stat label="Fase" value={PHASE_LABEL[s.phase ?? ""] ?? "—"} />
        <Stat label="Holders" value={s.holders ? String(s.holders.holderCount) : "—"} />
        <Stat label="Top 10 (solo wallets)" value={pct(s.holders?.top10Pct)} />
      </section>

      <PracticePanel mint={mint} mcNow={m?.marketCapUsd ?? null} />

      <h2>Vetos</h2>
      <table>
        <thead><tr><th>Regla</th><th>Resultado</th><th>Motivo</th></tr></thead>
        <tbody>
          {(s.rules ?? []).map((r) => (
            <tr key={r.id}>
              <td><strong>{r.id}</strong> {r.name}</td>
              <td><span className={`status ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
              <td>{r.motivo}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {s.holders && (
        <>
          <h2>Mayores holders</h2>
          <table>
            <thead><tr><th>Wallet</th><th>% del supply</th></tr></thead>
            <tbody>
              {s.holders.excludedAccounts.map((h) => (
                <tr key={h.owner} className="muted"><td className="mono">{shortAddr(h.owner)} ({h.reason})</td><td>{pct(h.pct)}</td></tr>
              ))}
              {s.holders.top.map((h) => (
                <tr key={h.owner}>
                  <td className="mono"><a href={`https://solscan.io/account/${h.owner}`} target="_blank" rel="noreferrer">{shortAddr(h.owner)}</a></td>
                  <td>{pct(h.pct)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      {s.errors?.length > 0 && (
        <p className="error small">Avisos de la última foto: {s.errors.join(" · ")}</p>
      )}

      <h2>Historial de fotos</h2>
      <table>
        <thead><tr><th>Cuándo</th><th>MC</th><th>Holders</th><th>Top 10</th><th>Veredicto</th><th>Créditos</th></tr></thead>
        <tbody>
          {snaps.map((x) => (
            <tr key={x.id}>
              <td>{new Date(x.taken_at).toLocaleString("es-ES")}</td>
              <td>{usd(x.market?.marketCapUsd)}</td>
              <td>{x.holders?.holderCount ?? "—"}</td>
              <td>{pct(x.holders?.top10Pct)}</td>
              <td>{VERDICT_LABEL[x.verdict ?? ""] ?? "—"}</td>
              <td>{x.credits_used}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted small">Datos de mercado: DexScreener. Datos on-chain: Helius.</p>
    </>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="stat">
      <span className="muted small">{label}</span>
      <strong>{value}</strong>
    </div>
  );
}
