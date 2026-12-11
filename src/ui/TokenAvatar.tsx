import { useState } from "react";
import type { Token } from "../core/types";

/** Logo del token (DexScreener) o sus iniciales si no hay imagen. */
export default function TokenAvatar({ t, size = "md" }: { t: Pick<Token, "symbol" | "imageUrl">; size?: "sm" | "md" | "lg" }) {
  const [broken, setBroken] = useState(false);
  const initials = (t.symbol ?? "?").slice(0, 2).toUpperCase();
  return (
    <span className={`tavatar ${size}`}>
      {t.imageUrl && !broken
        ? <img src={t.imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        : <span>{initials}</span>}
    </span>
  );
}
