import { useTranslation } from "react-i18next";

import { useMedications } from "../lib/medications";
import { checkItems, useCheck } from "../lib/useCheck";
import { SEVERITY_FILL } from "./charts/SeverityOverview";
import { Icon } from "./Severity";

/** As medicines are confirmed, the check runs in the background and its headline appears here
 *  (the same cached result the Results page shows, so opening it is instant). */
export function LivePreview() {
  const { t } = useTranslation();
  const { meds, context } = useMedications();
  const items = checkItems(meds);
  const { data, isFetching, isError } = useCheck(items, context, items.length >= 1);
  if (items.length === 0) return null;

  const findings = data?.findings ?? [];
  const parts = (["contraindicated", "major", "moderate", "minor", "unknown"] as const)
    .map((s) => ({ s, n: findings.filter((f) => f.severity === s).length }))
    .filter((x) => x.n > 0);
  const s = data?.summary;

  return (
    <div className="space-y-1.5" aria-live="polite" aria-busy={isFetching}>
      <p className="flex items-center gap-2 text-sm font-medium">
        <span className={`inline-block h-2 w-2 rounded-full ${isFetching ? "animate-pulse bg-sev-moderate motion-reduce:animate-none" : "bg-primary"}`} aria-hidden="true" />
        <span className="text-muted">{isFetching ? t("preview.updating") : t("preview.label")}</span>
        {s && !isError && (
          <span className="flex items-center gap-1">
            {s.needs_attention > 0 ? <Icon name="warning" className="h-4 w-4 text-sev-major-ink" /> : <Icon name="check" className="h-4 w-4 text-primary" />}
            {s.headline}
          </span>
        )}
        {isError && <span className="text-muted">{t("preview.unavailable")}</span>}
      </p>
      {parts.length > 0 && (
        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded" aria-hidden="true">
          {parts.map(({ s: sev, n }) => (
            <div key={sev} style={{ flexGrow: n, background: SEVERITY_FILL[sev] }} />
          ))}
        </div>
      )}
    </div>
  );
}
