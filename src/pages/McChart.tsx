import type { Point } from "../core/types";
import { usd } from "../lib/format";

/** Gráfico simple del market cap en el tiempo. Los tramos recuperados con velas se dibujan discontinuos. */
export default function McChart({ points, marks }: { points: Point[]; marks: { at: number; side: "compra" | "venta" }[] }) {
  const pts = points.filter((p) => p[3] != null);
  if (pts.length < 2) return <p className="muted small">El gráfico aparece cuando haya al menos dos mediciones (una cada 5 minutos con la app abierta).</p>;
  const W = 900, H = 220, PAD = { l: 64, r: 12, t: 12, b: 24 };
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[3] as number);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [yMin, yMax] = [Math.min(...ys), Math.max(...ys)];
  const span = yMax - yMin || yMax || 1;
  const y0 = Math.max(0, yMin - span * 0.08), y1 = yMax + span * 0.08;
  const X = (t: number) => PAD.l + ((t - x0) / (x1 - x0 || 1)) * (W - PAD.l - PAD.r);
  const Y = (v: number) => PAD.t + (1 - (v - y0) / (y1 - y0 || 1)) * (H - PAD.t - PAD.b);

  // Separar en tramos en vivo y recuperados.
  const segs: { recovered: boolean; d: string }[] = [];
  pts.forEach((p, i) => {
    const rec = p[6] === 1;
    const cmd = `${X(p[0]).toFixed(1)},${Y(p[3] as number).toFixed(1)}`;
    const last = segs.at(-1);
    if (!last || last.recovered !== rec) {
      const prev = i > 0 ? `M${X(pts[i - 1][0]).toFixed(1)},${Y(pts[i - 1][3] as number).toFixed(1)} L` : "M";
      segs.push({ recovered: rec, d: `${prev}${cmd}` });
    } else last.d += ` L${cmd}`;
  });
  const ticks = [y0, (y0 + y1) / 2, y1];
  const fmtTime = (t: number) => new Date(t).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="chart" role="img" aria-label="Market cap en el tiempo">
      {ticks.map((v) => (
        <g key={v}>
          <line x1={PAD.l} x2={W - PAD.r} y1={Y(v)} y2={Y(v)} className="grid-line" />
          <text x={PAD.l - 6} y={Y(v) + 4} textAnchor="end" className="axis">{usd(v)}</text>
        </g>
      ))}
      <text x={PAD.l} y={H - 6} className="axis">{fmtTime(x0)}</text>
      <text x={W - PAD.r} y={H - 6} textAnchor="end" className="axis">{fmtTime(x1)}</text>
      {segs.map((s, i) => <path key={i} d={s.d} className={s.recovered ? "line recovered" : "line"} />)}
      {marks.filter((m) => m.at >= x0 && m.at <= x1).map((m, i) => {
        const near = pts.reduce((a, b) => (Math.abs(b[0] - m.at) < Math.abs(a[0] - m.at) ? b : a));
        return <circle key={i} cx={X(m.at)} cy={Y(near[3] as number)} r={5} className={m.side === "compra" ? "mark-buy" : "mark-sell"} />;
      })}
    </svg>
  );
}
