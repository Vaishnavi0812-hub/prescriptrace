import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { Finding, Severity } from "../../lib/api";
import { Icon, type IconName } from "../Severity";

export const SEVERITY_FILL: Record<Severity, string> = {
  contraindicated: "var(--color-sev-contraindicated)",
  major: "var(--color-sev-major)",
  moderate: "var(--color-sev-moderate)",
  minor: "var(--color-sev-minor)",
  unknown: "var(--color-chart-other)",
};
export const SEVERITY_ICON: Record<Severity, IconName> = {
  contraindicated: "stop",
  major: "warning",
  moderate: "alert",
  minor: "info",
  unknown: "question",
};
const INK: Record<Severity, string> = {
  contraindicated: "text-sev-contraindicated",
  major: "text-sev-major-ink",
  moderate: "text-sev-moderate-ink",
  minor: "text-sev-minor-ink",
  unknown: "text-muted",
};
const ORDER: Severity[] = ["contraindicated", "major", "moderate", "minor", "unknown"];

export const findingAnchor = (id: string): string => `finding-${id}`;

/** All warnings at a glance: one bar split by severity (icon + label + count beside each part,
 *  never colour alone). Tapping a level jumps to its first warning card. */
export function SeverityOverview({ findings }: { findings: Finding[] }) {
  const { t } = useTranslation();
  const [hover, setHover] = useState<Severity | null>(null);
  const counts = ORDER.map((s) => ({ s, n: findings.filter((f) => f.severity === s).length })).filter((x) => x.n > 0);
  if (counts.length === 0) return null;
  const total = counts.reduce((a, b) => a + b.n, 0);

  const jump = (s: Severity) => {
    const first = findings.find((f) => f.severity === s);
    const el = first && document.getElementById(findingAnchor(first.id));
    if (!el) return;
    el.closest("details")?.setAttribute("open", "");
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    el.focus({ preventScroll: true });
  };

  return (
    <section aria-labelledby="overview-h" className="space-y-2 rounded-xl border border-sand bg-surface p-4">
      <h2 id="overview-h" className="font-semibold">
        {t("overview.title", { count: total })}
      </h2>
      <div className="flex h-4 gap-0.5 overflow-hidden rounded" aria-hidden="true">
        {counts.map(({ s, n }) => (
          <div
            key={s}
            className="h-full transition-opacity"
            style={{ flexGrow: n, background: SEVERITY_FILL[s], opacity: hover && hover !== s ? 0.35 : 1 }}
          />
        ))}
      </div>
      <ul className="flex flex-wrap gap-2">
        {counts.map(({ s, n }) => (
          <li key={s}>
            <button
              type="button"
              onClick={() => jump(s)}
              onPointerEnter={() => setHover(s)}
              onPointerLeave={() => setHover(null)}
              onFocus={() => setHover(s)}
              onBlur={() => setHover(null)}
              className="flex min-h-11 items-center gap-1.5 rounded-full border border-sand px-3 text-sm hover:bg-cream"
              aria-describedby="overview-help"
            >
              <span className={INK[s]}>
                <Icon name={SEVERITY_ICON[s]} />
              </span>
              <span className="font-semibold tabular-nums">{n}</span>{" "}
              <span>{t(`severity.${s}`)}</span>
            </button>
          </li>
        ))}
      </ul>
      <p id="overview-help" className="text-xs text-muted">{t("overview.help")}</p>
    </section>
  );
}
