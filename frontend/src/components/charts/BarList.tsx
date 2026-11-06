import type { ReactNode } from "react";

export interface BarItem {
  key: string;
  label: ReactNode; // text (or icon + text); never coloured by the series
  value: number;
  color?: string; // mark colour; defaults to the single-series colour
  ariaLabel?: string; // for non-interactive rows ("acetaminophen: 162 alerts")
}

/** Horizontal bars: label above, bar and value below (fits 360 px with long names). Rows are
 *  buttons when `onSelect` is given; the value is always printed, so no tooltip is needed. */
export function BarList({
  items,
  onSelect,
  selected,
  max,
  describedBy,
}: {
  items: BarItem[];
  onSelect?: (key: string) => void;
  selected?: string | null;
  max?: number;
  describedBy?: string; // id of the text that says what tapping does
}) {
  const top = Math.max(1, max ?? Math.max(...items.map((i) => i.value)));
  return (
    <ul className="space-y-1">
      {items.map((item) => {
        const body = (
          <>
            <span className="block text-left text-sm">{item.label}</span>
            <span className="mt-1 flex items-center gap-2">
              <span className="h-3 flex-1 rounded-r-[4px] bg-transparent">
                <span
                  className="block h-3 rounded-r-[4px]"
                  style={{
                    width: `${Math.max(item.value > 0 ? 1.5 : 0, (item.value / top) * 100)}%`,
                    background: item.color ?? "var(--color-chart-1)",
                  }}
                />
              </span>
              <span className="w-12 shrink-0 text-right text-sm font-medium tabular-nums">{item.value}</span>
            </span>
          </>
        );
        return (
          <li key={item.key}>
            {onSelect ? (
              <button
                type="button"
                onClick={() => onSelect(item.key)}
                aria-describedby={describedBy}
                aria-pressed={selected === undefined ? undefined : selected === item.key}
                className={`block min-h-11 w-full rounded-lg px-2 py-1.5 hover:bg-cream ${
                  selected === item.key ? "bg-cream ring-2 ring-primary" : ""
                }`}
              >
                {body}
              </button>
            ) : (
              <div className="px-2 py-1.5" aria-label={item.ariaLabel} role="group">
                {body}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function StatTile({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="rounded-xl border border-sand bg-surface p-3">
      <p className="text-sm text-muted">{label}</p>
      <p className="text-2xl font-semibold">{value}</p>
      {note && <p className="text-xs text-muted">{note}</p>}
    </div>
  );
}
