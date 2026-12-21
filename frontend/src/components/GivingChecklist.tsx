import { useState } from "react";
import { useTranslation } from "react-i18next";

/** The "seven rights" nurses check before giving a medicine. Source linked below. */
const ITEMS = ["patient", "medicine", "dose", "route", "time", "reason", "record"] as const;
const SOURCE = "https://pubmed.ncbi.nlm.nih.gov/20335899/";

/** Shown to nurses: checks at the bedside that this app cannot do for them. Ticks are not stored. */
export function GivingChecklist() {
  const { t } = useTranslation();
  const [done, setDone] = useState<string[]>([]);
  return (
    <section aria-labelledby="giving-h" className="space-y-2 rounded-xl border border-sand bg-surface p-4">
      <h2 id="giving-h" className="text-xl font-bold">{t("giving.title")}</h2>
      <p className="text-sm text-muted">{t("giving.help")}</p>
      <ul>
        {ITEMS.map((k) => (
          <li key={k}>
            <label className="flex min-h-11 cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={done.includes(k)}
                onChange={(e) => setDone(e.target.checked ? [...done, k] : done.filter((x) => x !== k))}
                className="h-5 w-5 shrink-0 accent-primary"
              />
              {t(`giving.${k}`)}
            </label>
          </li>
        ))}
      </ul>
      <a href={SOURCE} target="_blank" rel="noreferrer noopener"
         className="inline-flex min-h-11 items-center text-sm text-primary underline">
        {t("giving.source")}
      </a>
    </section>
  );
}
