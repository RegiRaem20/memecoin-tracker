// Avisos dentro de la app: precio que cruza un MC y subidas bruscas de volumen.
// Solo funcionan con la app abierta (no hay servidor).
import { useEffect, useRef, useState } from "react";
import type { MarketData } from "../../supabase/functions/_shared/types.ts";
import { useApp } from "./AppContext";
import type { AlertPrefs, PriceAlert } from "./types";
import { usd } from "../lib/format";

export const DEFAULT_PREFS: AlertPrefs = { sound: true, browser: false, volSpike: true };

/** Avisos de precio que se han cumplido con los datos actuales. */
export function firedAlerts(alerts: PriceAlert[], markets: Map<string, MarketData>): PriceAlert[] {
  return alerts.filter((a) => {
    if (a.firedAt) return false;
    const mc = markets.get(a.mint)?.marketCapUsd;
    if (mc == null) return false;
    return a.dir === "sube" ? mc >= a.mc : mc <= a.mc;
  });
}

/** Volumen de 5 min muy por encima de la media de la última hora. */
export function volumeSpike(m: MarketData | undefined): number | null {
  const v5 = m?.extra?.volumeM5, v1 = m?.extra?.volumeH1;
  if (v5 == null || v1 == null || v5 < 2000) return null;
  const avg5 = (v1 - v5) / 11;
  if (avg5 <= 0) return v5 >= 5000 ? 99 : null;
  const x = v5 / avg5;
  return x >= 3 ? x : null;
}

export interface Toast { id: string; mint: string; title: string; text: string; tone: "up" | "down" | "info"; at: number }

function beep(tone: "up" | "down" | "info") {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const notes = tone === "up" ? [660, 880] : tone === "down" ? [520, 390] : [700, 700];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = "sine";
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.16);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + i * 0.18); o.stop(ctx.currentTime + i * 0.18 + 0.18);
    });
    setTimeout(() => ctx.close(), 800);
  } catch { /* sin audio */ }
}

/** Revisa los avisos en cada actualización de precios y muestra notificaciones. */
export function useAlerts() {
  const { state, markets, update } = useApp();
  const [toasts, setToasts] = useState<Toast[]>([]);
  const spikeAt = useRef(new Map<string, number>());
  const prefs = state.alertPrefs ?? DEFAULT_PREFS;

  useEffect(() => {
    if (!markets.size) return;
    const out: Toast[] = [];
    const fired = firedAlerts(state.alerts ?? [], markets);
    for (const a of fired) {
      const t = state.tokens[a.mint];
      out.push({ id: a.id, mint: a.mint, title: `${t?.symbol ?? "Moneda"} ${a.dir === "sube" ? "ha subido" : "ha bajado"} a ${usd(a.mc)}`, text: `MC ahora: ${usd(markets.get(a.mint)?.marketCapUsd)}`, tone: a.dir === "sube" ? "up" : "down", at: Date.now() });
    }
    if (fired.length) {
      const ids = new Set(fired.map((a) => a.id));
      update((s) => ({ ...s, alerts: (s.alerts ?? []).map((a) => (ids.has(a.id) ? { ...a, firedAt: Date.now() } : a)) }));
    }
    if (prefs.volSpike) {
      for (const t of Object.values(state.tokens)) {
        if (!t.active) continue;
        const x = volumeSpike(markets.get(t.mint));
        const last = spikeAt.current.get(t.mint) ?? 0;
        if (x && Date.now() - last > 15 * 60_000) {
          spikeAt.current.set(t.mint, Date.now());
          const ch = markets.get(t.mint)?.change?.m5;
          out.push({ id: `vol-${t.mint}-${Date.now()}`, mint: t.mint, title: `${t.symbol ?? "Moneda"}: volumen disparado`, text: `${x >= 99 ? "Mucho" : `${x.toFixed(1)}x el`} volumen normal en 5 min${ch != null ? ` · precio ${ch > 0 ? "+" : ""}${ch.toFixed(1)}%` : ""}`, tone: ch != null && ch < 0 ? "down" : "info", at: Date.now() });
        }
      }
    }
    if (!out.length) return;
    setToasts((cur) => [...out, ...cur].slice(0, 6));
    if (prefs.sound) beep(out[0].tone);
    if (prefs.browser && "Notification" in window && Notification.permission === "granted") {
      for (const o of out) try { new Notification(o.title, { body: o.text }); } catch { /* sin notificaciones */ }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [markets]);

  return { toasts, dismiss: (id: string) => setToasts((c) => c.filter((x) => x.id !== id)) };
}
