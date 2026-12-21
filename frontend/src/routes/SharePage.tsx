import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";

import { Icon } from "../components/Severity";
import { useMedications } from "../lib/medications";
import { readShare } from "../lib/share";

/** Opens a shared medicine list. The list came inside the link; nothing was fetched or stored. */
export default function SharePage() {
  const { t } = useTranslation();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { restore, meds: current } = useMedications();
  const shared = useMemo(() => readShare(hash), [hash]);

  if (!shared) {
    return (
      <section className="space-y-3 py-6" role="alert">
        <h1 className="text-xl font-bold">{t("share.invalidTitle")}</h1>
        <p>{t("share.invalid")}</p>
        <Link to="/check" className="inline-flex min-h-11 items-center font-semibold text-primary underline">{t("results.back")}</Link>
      </section>
    );
  }
  const c = shared.context;
  const details = c
    ? [c.age_group && t(`context.ages.${c.age_group}`), c.pregnant && t("context.pregnant"), c.renal && t("context.renal"), c.hepatic && t("context.hepatic")].filter(Boolean)
    : [];

  return (
    <section className="space-y-4 py-4">
      <h1 className="text-2xl font-bold">{t("share.openTitle")}</h1>
      <p className="flex items-start gap-2 text-sm text-muted">
        <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
        {t("share.openPrivacy")}
      </p>
      <ul className="space-y-2">
        {shared.meds.map((m) => (
          <li key={m.id} className="rounded-xl border border-sand bg-surface p-3">
            <p className="font-semibold">{m.text}</p>
            {m.picked!.ingredientNames.length > 0 && <p className="text-sm text-muted">{t("check.contains", { names: m.picked!.ingredientNames.join(", ") })}</p>}
            {m.batch && <p className="text-sm">{t("recalls.batch")}: {m.batch}</p>}
          </li>
        ))}
      </ul>
      {details.length > 0 && <p className="text-sm">{t("share.withDetails", { list: details.join(", ") })}</p>}
      {current.length > 0 && <p className="text-sm text-sev-moderate-ink">{t("share.replaces", { count: current.length })}</p>}
      <button type="button" onClick={() => {
                restore(shared.meds, shared.context ?? { age_group: null, pregnant: false, renal: false, hepatic: false });
                navigate("/results");
              }}
              className="min-h-14 w-full rounded-xl bg-primary px-4 text-lg font-semibold text-white hover:bg-primary-hover">
        {t("share.open")}
      </button>
    </section>
  );
}
