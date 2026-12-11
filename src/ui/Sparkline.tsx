/** Mini gráfico de línea (SVG) para tarjetas y tablas. */
export default function Sparkline({ values, width = 120, height = 36 }: { values: number[]; width?: number; height?: number }) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 2) return <svg width={width} height={height} className="spark" />;
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * width).toFixed(1)},${(height - 2 - ((x - min) / span) * (height - 4)).toFixed(1)}`);
  const up = v[v.length - 1] >= v[0];
  const id = `g${Math.random().toString(36).slice(2, 8)}`;
  return (
    <svg width={width} height={height} className={`spark ${up ? "up" : "down"}`} viewBox={`0 0 ${width} ${height}`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".35" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`M0,${height} L${pts.join(" L")} L${width},${height} Z`} fill={`url(#${id})`} />
      <path d={`M${pts.join(" L")}`} fill="none" stroke="currentColor" strokeWidth="1.8" />
    </svg>
  );
}
