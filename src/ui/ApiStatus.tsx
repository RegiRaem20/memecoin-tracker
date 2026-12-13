// Estado de las APIs gratuitas: solo aparece cuando alguna falla o está limitada.
import { useEffect, useState } from "react";
import { SOURCE_LABEL, useHealth, type Source } from "../core/net";

const SHOW_FOR_MS = 3 * 60_000;

export default function ApiStatus() {
  const health = useHealth();
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 30_000); return () => clearInterval(t); }, []);
  const now = Date.now();
  const bad = (Object.keys(health) as Source[])
    .map((k) => ({ k, h: health[k] }))
    .filter(({ h }) => h && !h.ok && now - h.at < SHOW_FOR_MS);
  if (!bad.length) return null;
  const text = bad.map(({ h }) => h!.msg).join(" · ");
  return (
    <span className="api-status" title={text} role="status">
      <span className="api-dot" aria-hidden="true" />
      <span className="api-text">{bad.length === 1 ? bad[0].h!.msg : `${bad.map(({ k }) => SOURCE_LABEL[k]).join(", ")} con problemas`}</span>
    </span>
  );
}
