import { useTranslation } from "react-i18next";

import { clearUsage, useUsage } from "../lib/review";

/** What the app has actually added for this user: counts from finished reviews on this device. */
export function UsagePanel() {
  const { t } = useTranslation();
  const usage = useUsage();
  return (
    <section aria-labelledby="usage-h" className="space-y-2 rounded-xl border border-sand bg-surface p-4">
      <h2 id="usage-h" className="text-xl font-bold">{t("usage.title")}</h2>
      <p className="text-sm text-muted">{t("usage.privacy")}</p>
      {usage.checks === 0 ? (
        <p>{t("usage.empty")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
            {(["checks", "reviewed", "known", "new"] as const).map((k) => (
              <div key={k} className="contents">
                <dt>{t(`usage.${k}`)}</dt>
                <dd className="text-right font-bold">{usage[k]}</dd>
              </div>
            ))}
          </dl>
          <button type="button" onClick={clearUsage} className="min-h-11 text-sm font-medium text-primary underline">
            {t("usage.clear")}
          </button>
        </>
      )}
    </section>
  );
}
