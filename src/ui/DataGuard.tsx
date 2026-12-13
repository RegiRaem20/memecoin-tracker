// Avisos que protegen tus datos: datos dañados al abrir, app abierta en otra pestaña
// y recordatorio de descargar una copia.
import { useEffect, useState } from "react";
import { useApp } from "../core/AppContext";
import { listBackups, type BackupMeta } from "../core/backup";
import { downloadText, exportState, lastExportAt, markExported } from "../core/storage";
import { ago } from "../lib/format";

const REMIND_AFTER_MS = 7 * 86_400_000;
const REASON: Record<BackupMeta["reason"], string> = { auto: "automática", rescate: "rescate (datos dañados)", "antes-de-restaurar": "antes de restaurar" };

export function downloadBackup(json: string, prefix = "memecoin-tracker") {
  downloadText(json, `${prefix}-${new Date().toISOString().slice(0, 10)}.json`);
}

/** Lista de copias automáticas guardadas en este navegador, con botón para volver a cada una. */
export function BackupList({ onDone }: { onDone?: () => void }) {
  const { restoreBackup } = useApp();
  const [list, setList] = useState<BackupMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => listBackups().then(setList).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  useEffect(() => { load(); }, []);
  if (error) return <p className="muted small">{error}</p>;
  if (!list) return <p className="muted small">Buscando copias…</p>;
  const usable = list.filter((b) => b.reason !== "rescate");
  if (!usable.length) return <p className="muted small">Todavía no hay copias automáticas: la primera se hace en cuanto sigas alguna moneda, y luego una cada hora.</p>;
  return (
    <ul className="backup-list">
      {usable.slice(0, 8).map((b) => (
        <li key={b.at}>
          <span><b>{new Date(b.at).toLocaleString("es-ES", { dateStyle: "short", timeStyle: "short" })}</b> <span className="muted small">({ago(b.at)} · {b.tokens} monedas · {b.kb} KB · {REASON[b.reason]})</span></span>
          <button className="secondary small-btn" onClick={async () => {
            if (!confirm("¿Volver a esta copia? Lo que hay ahora se guarda antes en otra copia, por si acaso.")) return;
            try { await restoreBackup(b.at); onDone?.(); load(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
          }}>Volver a esta</button>
        </li>
      ))}
    </ul>
  );
}

export default function DataGuard() {
  const { leader, takeOver, damaged, discardDamaged, state } = useApp();
  const [remindHidden, setRemindHidden] = useState(() => sessionStorage.getItem("memecoin-tracker-recordatorio") === "1");

  if (leader === false) {
    return (
      <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="otra-pestana">
        <div className="card stack overlay-card">
          <h2 id="otra-pestana">La app está abierta en otra pestaña</h2>
          <p className="muted">Para no mezclar ni perder datos, solo una pestaña puede trabajar a la vez. Esta pestaña está en pausa.</p>
          <button onClick={takeOver}>Usar esta pestaña</button>
          <p className="muted small">La otra pestaña se quedará en pausa.</p>
        </div>
      </div>
    );
  }

  if (damaged) {
    return (
      <div className="card stack guard danger" role="alert">
        <b>No se pudieron leer tus datos guardados</b>
        <p className="small">
          No se ha borrado nada: se guardó una copia de rescate y la app no guardará nada hasta que elijas.
          Lo normal es volver a la última copia automática.
        </p>
        <BackupList />
        <div className="row wrap">
          <button className="secondary" onClick={() => downloadBackup(damaged, "memecoin-tracker-danado")}>Descargar los datos dañados</button>
          <button className="secondary" onClick={() => { if (confirm("¿Empezar de cero? Los datos dañados se quedan en la copia de rescate.")) discardDamaged(); }}>Empezar de cero</button>
        </div>
      </div>
    );
  }

  const hasData = Object.keys(state.tokens).length > 0 || state.paper.fills.length > 0;
  const last = lastExportAt();
  if (leader && hasData && !remindHidden && (!last || Date.now() - last > REMIND_AFTER_MS)) {
    return (
      <div className="card guard row wrap" role="status">
        <span className="small grow">
          {last ? `Tu última copia descargada es de ${ago(last)}.` : "Aún no has descargado ninguna copia."} La app guarda copias automáticas, pero solo en este navegador:
          descarga una de vez en cuando por si cambias de dispositivo o borras el navegador.
        </span>
        <button onClick={() => { downloadBackup(exportState(state)); markExported(); setRemindHidden(true); }}>Descargar copia</button>
        <button className="secondary" onClick={() => { sessionStorage.setItem("memecoin-tracker-recordatorio", "1"); setRemindHidden(true); }}>Más tarde</button>
      </div>
    );
  }
  return null;
}
