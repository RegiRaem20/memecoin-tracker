import { useState } from "react";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { useApp } from "../core/AppContext";
import { buy, paperPortfolio } from "../core/engine";
import { positionSol, type EntryPlan } from "../core/entry";
import { usd } from "../lib/format";

const STANCE_ICON = { zona: "🎯", esperar: "⏳", no_entrar: "⛔" } as const;

export default function EntryPanel({ plan, mint, m, mcNow }: { plan: EntryPlan; mint: string; m: MarketData | undefined; mcNow: number | null }) {
  const { state, update, getState } = useApp();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const p = paperPortfolio(state);
  const mid = plan.zoneLow != null && plan.zoneHigh != null ? (plan.zoneLow + plan.zoneHigh) / 2 : null;
  const size = mid && plan.stop && plan.sizePct ? positionSol(p.cash, plan.sizePct, mid, plan.stop) : null;
  const limitMc = mid && mcNow ? Math.min(mid, mcNow * 0.99) : mid;

  function placeLimit() {
    if (!limitMc) return;
    try {
      const amount = Math.max(0.05, Number((size ?? 0.2).toFixed(3)));
      update(() => buy(getState(), mint, amount, "limite", Math.round(limitMc), m ?? null, new Date()));
      setMsg({ ok: true, text: `Orden de compra límite de ${amount} SOL a ${usd(limitMc)} de MC creada. Cuando se ejecute, pon el stop en ${usd(plan.stop)} desde Práctica.` });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : String(e) });
    }
  }

  const span = plan.stop && plan.target2 ? plan.target2 - plan.stop : null;
  const pos = (v: number | null) => (v != null && span && plan.stop ? Math.min(100, Math.max(0, ((v - plan.stop) / span) * 100)) : 0);

  return (
    <section className={`entrypanel ${plan.stance}`}>
      <div className="ta-head">
        <div>
          <span className="eyebrow">Entrada sugerida · orientativa, para practicar</span>
          <h2>{STANCE_ICON[plan.stance]} {plan.title}</h2>
        </div>
        {plan.stance !== "no_entrar" && limitMc && (
          <button onClick={placeLimit}>Poner compra límite a {usd(limitMc)}{size ? ` · ${size.toLocaleString("es-ES", { maximumFractionDigits: 2 })} SOL` : ""}</button>
        )}
      </div>
      {plan.zoneLow != null && plan.stop != null && (
        <>
          <div className="entry-levels">
            <div className="lv stop"><span>Stop</span><b>{usd(plan.stop)}</b></div>
            <div className="lv zone"><span>Zona de compra</span><b>{usd(plan.zoneLow)} – {usd(plan.zoneHigh)}</b></div>
            <div className="lv t1"><span>Objetivo 1</span><b>{usd(plan.target1)}</b></div>
            <div className="lv t2"><span>Objetivo 2</span><b>{usd(plan.target2)}</b></div>
            <div className="lv"><span>Beneficio / riesgo</span><b>{plan.rr?.toLocaleString("es-ES", { maximumFractionDigits: 1 }) ?? "—"}</b></div>
          </div>
          <div className="entry-track">
            <i className="zone" style={{ left: `${pos(plan.zoneLow)}%`, width: `${pos(plan.zoneHigh) - pos(plan.zoneLow)}%` }} />
            <i className="t1" style={{ left: `${pos(plan.target1)}%` }} />
            {mcNow != null && <i className="now" style={{ left: `${pos(mcNow)}%` }} title={`Ahora: ${usd(mcNow)}`} />}
          </div>
          <div className="entry-track-labels small muted"><span>Stop</span><span>Ahora {usd(mcNow)}</span><span>Objetivo 2</span></div>
        </>
      )}
      <ul className="entry-reasons">{plan.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {msg && <p className={`small ${msg.ok ? "up" : "down"}`}>{msg.text}</p>}
    </section>
  );
}
