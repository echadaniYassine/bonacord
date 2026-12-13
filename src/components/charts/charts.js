import { niceScale } from "./scale";

// Report charts drawn as SVG by Server Components: no chart library and no
// JavaScript in the browser. Horizontal positions are percentages, so the SVG
// fills its column at any width while the text keeps its real size (a scaled
// viewBox would shrink the labels on phones). Each mark has a <title>: the
// browser shows it as a tooltip on hover. Every chart sits next to a table
// with the same numbers (see the reports page), for screen readers and for
// colors that are hard to tell apart.

const PLOT_HEIGHT = 200;
const AXIS_WIDTH = 56;
const LABEL_BAND = 24; // month labels under the plot

// Series colors as full class names, so Tailwind finds them in the source.
export const SERIES = [
  { fill: "fill-series-1", bg: "bg-series-1", stroke: "stroke-series-1" },
  { fill: "fill-series-2", bg: "bg-series-2", stroke: "stroke-series-2" },
  { fill: "fill-series-3", bg: "bg-series-3", stroke: "stroke-series-3" },
  { fill: "fill-series-4", bg: "bg-series-4", stroke: "stroke-series-4" },
  { fill: "fill-series-5", bg: "bg-series-5", stroke: "stroke-series-5" },
];
export const OTHER_SERIES = { fill: "fill-line-strong", bg: "bg-line-strong", stroke: "stroke-line-strong" };

const pct = (n) => `${n}%`;

export function ChartLegend({ items }) {
  return (
    <ul className="flex flex-wrap gap-x-lg gap-y-xs text-small text-muted">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-xs">
          {item.dashed ? (
            <span aria-hidden="true" className="w-4 border-t-2 border-dashed border-line-strong" />
          ) : (
            <span aria-hidden="true" className={`size-2.5 rounded-sm ${item.color.bg}`} />
          )}
          {item.label}
        </li>
      ))}
    </ul>
  );
}

// The value axis: its own small SVG on the left, aligned with the gridlines.
function ValueAxis({ ticks, y, format }) {
  return (
    <svg width={AXIS_WIDTH} height={PLOT_HEIGHT + LABEL_BAND} aria-hidden="true" className="shrink-0 overflow-visible">
      {ticks.map((tick) => (
        <text key={tick} x={AXIS_WIDTH - 8} y={y(tick)} dy="0.32em" textAnchor="end" className="fill-muted text-label">
          {format(tick)}
        </text>
      ))}
    </svg>
  );
}

function Grid({ ticks, y }) {
  return ticks.map((tick) => (
    <line
      key={tick}
      x1="0"
      x2="100%"
      y1={y(tick)}
      y2={y(tick)}
      className={tick === 0 ? "stroke-line-strong" : "stroke-line"}
      strokeWidth="1"
      shapeRendering="crispEdges"
    />
  ));
}

// Month labels; on phones only every other month, so they never collide.
function MonthLabels({ months }) {
  const slot = 100 / months.length;
  return months.map((name, i) => (
    <text
      key={name}
      x={pct((i + 0.5) * slot)}
      y={PLOT_HEIGHT + 16}
      textAnchor="middle"
      className={`fill-muted text-label ${i % 2 === 1 ? "max-sm:hidden" : ""}`}
    >
      {name}
    </text>
  ));
}

/**
 * Stacked columns: one column per month, one segment per series.
 * series: [{ key, label, color, values: [12 numbers] }]
 */
export function StackedColumnChart({ months, series, formatAxis, formatValue, label }) {
  const totals = months.map((_, i) => series.reduce((sum, s) => sum + s.values[i], 0));
  const { max, ticks } = niceScale(Math.max(...totals));
  const y = (value) => PLOT_HEIGHT - (value / max) * PLOT_HEIGHT;
  const slot = 100 / months.length;
  const barWidth = slot * 0.56;

  return (
    <div className="flex">
      <ValueAxis ticks={ticks} y={y} format={formatAxis} />
      <svg width="100%" height={PLOT_HEIGHT + LABEL_BAND} role="img" aria-label={label} className="min-w-0 flex-1 overflow-visible">
        <Grid ticks={ticks} y={y} />
        {months.map((month, i) => {
          const x = pct(i * slot + (slot - barWidth) / 2);
          let base = PLOT_HEIGHT;
          const visible = series.filter((s) => s.values[i] > 0);
          return (
            <g key={month}>
              <title>{`${month}: ${formatValue(totals[i])}`}</title>
              {visible.map((s, index) => {
                const height = (s.values[i] / max) * PLOT_HEIGHT;
                const top = base - height;
                base = top;
                // a 2px gap of surface between stacked segments
                const gap = index > 0 && height > 3 ? 2 : 0;
                const isTop = index === visible.length - 1;
                const segmentHeight = Math.max(height - gap, 0.5);
                return (
                  <g key={s.key} className={s.color.fill}>
                    <title>{`${s.label} · ${month}: ${formatValue(s.values[i])}`}</title>
                    {/* rounded data end on top, square on the baseline side */}
                    <rect x={x} width={pct(barWidth)} y={top} height={segmentHeight} rx={isTop ? 4 : 0} />
                    {isTop && segmentHeight > 4 && (
                      <rect x={x} width={pct(barWidth)} y={top + segmentHeight / 2} height={segmentHeight / 2} />
                    )}
                  </g>
                );
              })}
            </g>
          );
        })}
        <MonthLabels months={months} />
      </svg>
    </div>
  );
}

/**
 * Lines over the 12 months. A null value leaves the line open (a month that
 * has not happened yet). lines: [{ key, label, color, dashed, markers, values }]
 */
export function LineChart({ months, lines, formatAxis, formatValue, label }) {
  const all = lines.flatMap((l) => l.values).filter((v) => v != null);
  const { max, ticks } = niceScale(Math.max(...all, 0));
  const y = (value) => PLOT_HEIGHT - (Math.max(value, 0) / max) * PLOT_HEIGHT;
  const slot = 100 / months.length;
  // The lines use a 1000-wide viewBox stretched to the plot (strokes keep 2px);
  // markers and labels use percentages, so they stay round.
  const vx = (i) => ((i + 0.5) * 1000) / months.length;

  return (
    <div className="flex">
      <ValueAxis ticks={ticks} y={y} format={formatAxis} />
      <svg width="100%" height={PLOT_HEIGHT + LABEL_BAND} role="img" aria-label={label} className="min-w-0 flex-1 overflow-visible">
        <Grid ticks={ticks} y={y} />
        <svg viewBox={`0 0 1000 ${PLOT_HEIGHT}`} width="100%" height={PLOT_HEIGHT} preserveAspectRatio="none" className="overflow-visible">
          {lines.map((line) => {
            const points = line.values
              .map((v, i) => (v == null ? null : `${vx(i)},${y(v)}`))
              .filter(Boolean)
              .join(" ");
            return (
              <polyline
                key={line.key}
                points={points}
                fill="none"
                className={line.color.stroke}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeDasharray={line.dashed ? "5 5" : undefined}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
        {lines
          .filter((line) => line.markers)
          .map((line) =>
            line.values.map((v, i) =>
              v == null ? null : (
                <g key={`${line.key}-${months[i]}`}>
                  <title>{`${line.label} · ${months[i]}: ${formatValue(v)}`}</title>
                  {/* bigger invisible target, then the 8px marker with a surface ring */}
                  <circle cx={pct((i + 0.5) * slot)} cy={y(v)} r="10" fill="transparent" />
                  <circle cx={pct((i + 0.5) * slot)} cy={y(v)} r="4" className={`${line.color.fill} stroke-surface`} strokeWidth="2" />
                </g>
              ),
            ),
          )}
        <MonthLabels months={months} />
      </svg>
    </div>
  );
}

/** Horizontal bars, one per row, with the value written at the end (single series). */
export function BarList({ rows, color }) {
  const max = Math.max(...rows.map((r) => r.value), 0) || 1;
  return (
    <ul className="flex flex-col gap-md">
      {rows.map((row) => (
        <li key={row.key} className="flex flex-col gap-xs">
          <div className="flex items-baseline justify-between gap-md">
            <span className="min-w-0 truncate">{row.label}</span>
            <span className="shrink-0 font-mono text-mono">{row.valueLabel}</span>
          </div>
          <svg width="100%" height="10" aria-hidden="true" className="block">
            <rect width="100%" height="10" rx="4" className="fill-neutral-soft" />
            {row.value > 0 && <rect width={pct(Math.max((row.value / max) * 100, 1))} height="10" rx="4" className={color.fill} />}
          </svg>
          {row.note && <span className="text-small text-muted">{row.note}</span>}
        </li>
      ))}
    </ul>
  );
}