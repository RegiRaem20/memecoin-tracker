import { Link } from "react-router-dom";
import { useAlerts } from "../core/alerts";

export default function Toasts() {
  const { toasts, dismiss } = useAlerts();
  if (!toasts.length) return null;
  return (
    <div className="toasts">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.tone}`}>
          <Link to={`/token/${t.mint}`} onClick={() => dismiss(t.id)}>
            <b>🔔 {t.title}</b>
            <span>{t.text}</span>
          </Link>
          <button className="link" onClick={() => dismiss(t.id)}>✕</button>
        </div>
      ))}
    </div>
  );
}
