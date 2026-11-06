import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";

import { useElementWidth } from "./useElementWidth";

export interface Series {
  key: string;
  label: string;
  color: string; // CSS colour for the mark only (text never uses it)
}

export interface Column {
  key: string;
  short: string; // axis label ("Jan", "2024")
  long: string; // tooltip / table label ("January 2026")
  values: Record<string, number>;
}

const HEIGHT = 180;
const PAD = { top: 12, right: 8, bottom: 28, left: 36 };
const GAP = 2; // surface gap between stacked segments

/** Columns over time, optionally stacked. Hover, tap or arrow keys show the values; every value is
 *  also in the table view. One y-axis, hairline grid, 4px rounded data ends. */
export function ColumnChart({
  columns,
  series,
  title,
  unit,
  labelEvery = 1,
}: {
  columns: Column[];
  series: Series[];
  title: string;
  unit: (n: number) => string; // "215 alerts"
  labelEvery?: number;
}) {
  const { t } = useTranslation();
  const [ref, width] = useElementWidth<HTMLDivElement>(340);
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const plotRef = useRef<SVGRectElement>(null);
  const descId = useId();

  const totals = columns.map((c) => series.reduce((s, x) => s + (c.values[x.key] ?? 0), 0));
  const max = Math.max(1, ...totals);
  const ticks = useMemo(() => niceTicks(max), [max]);
  const top = ticks[ticks.length - 1] ?? max;
  const plotW = Math.max(40, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, columns.length);
  const barW = Math.max(1, Math.min(24, band * 0.7));
  const y = (v: number) => PAD.top + plotH - (v / top) * plotH;

  const pick = (e: PointerEvent<SVGRectElement>) => {
    const box = plotRef.current?.getBoundingClientRect();
    if (!box || box.width === 0) return;
    const i = Math.floor(((e.clientX - box.left) / box.width) * columns.length);
    setActive(Math.min(columns.length - 1, Math.max(0, i)));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      setActive((i) => Math.min(columns.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : columns.length)) + step)));
    } else if (e.key === "Escape") setActive(null);
  };

  const current = active !== null ? columns[active] : undefined;
  const tipLeft = active !== null ? Math.min(Math.max(PAD.left + band * (active + 0.5), 70), width - 70) : 0;

  return (
    <figure className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <figcaption className="font-semibold">{title}</figcaption>
        <button
          type="button"
          onClick={() => setTable((v) => !v)}
          className="min-h-11 shrink-0 rounded-lg border border-border-strong px-3 text-sm"
          aria-pressed={table}
        >
          {table ? t("charts.showChart") : t("charts.showTable")}
        </button>
      </div>
      {series.length > 1 && <Legend series={series} />}

      {table ? (
        // A scrollable region must be reachable by keyboard to scroll it (WCAG 2.1.1).
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        <div className="max-h-72 overflow-auto rounded-lg border border-sand" tabIndex={0} role="region" aria-label={title}>
          <table className="w-full text-sm tabular-nums">
            <thead className="sticky top-0 bg-cream">
              <tr>
                <th className="px-2 py-1 text-left">{t("charts.period")}</th>
                {series.length > 1 && series.map((s) => <th key={s.key} className="px-2 py-1 text-right">{s.label}</th>)}
                <th className="px-2 py-1 text-right">{t("charts.total")}</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((c, i) => (
                <tr key={c.key} className="border-t border-sand">
                  <td className="px-2 py-1">{c.long}</td>
                  {series.length > 1 && series.map((s) => <td key={s.key} className="px-2 py-1 text-right">{c.values[s.key] ?? 0}</td>)}
                  <td className="px-2 py-1 text-right font-medium">{totals[i]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div ref={ref} className="relative">
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={title}
            aria-describedby={descId}
            tabIndex={0}
            onKeyDown={onKey}
            onBlur={() => setActive(null)}
            className="block touch-pan-y outline-offset-2"
          >
            {ticks.map((v) => (
              <g key={v}>
                <line x1={PAD.left} x2={PAD.left + plotW} y1={y(v)} y2={y(v)} stroke="var(--color-grid)" strokeWidth={1} />
                <text x={PAD.left - 6} y={y(v) + 4} textAnchor="end" className="fill-muted text-[11px] tabular-nums">
                  {compact(v)}
                </text>
              </g>
            ))}
            {columns.map((c, i) => {
              const x = PAD.left + band * i + (band - barW) / 2;
              let base = y(0);
              const parts = series.filter((s) => (c.values[s.key] ?? 0) > 0);
              return (
                <g key={c.key} opacity={active === null || active === i ? 1 : 0.45}>
                  {parts.map((s, j) => {
                    const h = ((c.values[s.key] ?? 0) / top) * plotH;
                    const isTop = j === parts.length - 1;
                    const segH = Math.max(0, h - (isTop ? 0 : GAP));
                    const yTop = base - h;
                    base = yTop;
                    return <path key={s.key} d={columnPath(x, yTop + (isTop ? 0 : GAP), barW, segH, isTop ? Math.min(4, barW / 2, segH) : 0)} fill={s.color} />;
                  })}
                </g>
              );
            })}
            <line x1={PAD.left} x2={PAD.left + plotW} y1={y(0)} y2={y(0)} stroke="var(--color-border-strong)" strokeWidth={1} />
            {columns.map((c, i) =>
              i % labelEvery === 0 ? (
                <text key={c.key} x={PAD.left + band * (i + 0.5)} y={HEIGHT - 8} textAnchor="middle" className="fill-muted text-[11px]">
                  {c.short}
                </text>
              ) : null,
            )}
            {active !== null && (
              <line x1={PAD.left + band * (active + 0.5)} x2={PAD.left + band * (active + 0.5)} y1={PAD.top} y2={y(0)} stroke="var(--color-border-strong)" strokeWidth={1} />
            )}
            {/* Hit layer: the nearest column follows the pointer (thin columns are hard to hit). */}
            <rect
              ref={plotRef}
              x={PAD.left}
              y={PAD.top}
              width={plotW}
              height={plotH}
              fill="transparent"
              onPointerMove={pick}
              onPointerDown={pick}
              onPointerLeave={() => setActive(null)}
            />
          </svg>
          <p id={descId} className="sr-only">
            {t("charts.keyboardHint")}
          </p>
          {current && (
            <div
              role="status"
              className="pointer-events-none absolute top-0 z-10 w-36 -translate-x-1/2 rounded-lg border border-sand bg-surface p-2 text-sm shadow-md"
              style={{ left: tipLeft }}
            >
              <p className="font-semibold">{unit(totals[active!] ?? 0)}</p>
              <p className="text-muted">{current.long}</p>
              {series.length > 1 &&
                series.map((s) => (
                  <p key={s.key} className="flex items-center gap-1.5">
                    <span className="inline-block h-0.5 w-3 rounded" style={{ background: s.color }} aria-hidden="true" />
                    <span className="font-medium tabular-nums">{current.values[s.key] ?? 0}</span>
                    <span className="text-muted">{s.label}</span>
                  </p>
                ))}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}

export function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {series.map((s) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="inline-block h-3 w-3 rounded-sm" style={{ background: s.color }} aria-hidden="true" />
          {s.label}
        </li>
      ))}
    </ul>
  );
}

/** Rounded top (data end), square bottom (baseline). */
function columnPath(x: number, y: number, w: number, h: number, r: number): string {
  if (h <= 0) return "";
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

export function niceTicks(max: number): number[] {
  const raw = max / 3;
  const pow = 10 ** Math.floor(Math.log10(Math.max(1, raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? pow * 10;
  const out = [];
  for (let v = 0; v < max + step; v += step) {
    out.push(v);
    if (v >= max) break;
  }
  return out;
}

export function compact(n: number): string {
  if (n >= 1000) return `${Math.round(n / 100) / 10}K`.replace(".0K", "K");
  return String(n);
}
