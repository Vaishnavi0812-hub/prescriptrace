import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";

import { Icon } from "../components/Severity";
import { useMedications } from "../lib/medications";
import { deleteAllSaved, deleteSaved, useSavedChecks } from "../lib/saved";

/** Checks the user chose to save on this device. Opening one re-runs it with today's data. */
export default function SavedPage() {
  const { t, i18n } = useTranslation();
  const saved = useSavedChecks();
  const { restore } = useMedications();
  const navigate = useNavigate();
  const [confirmAll, setConfirmAll] = useState(false);

  return (
    <section className="space-y-5 py-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("saved.title")}</h1>
        <p className="flex items-start gap-2 rounded-xl bg-cream p-3 text-sm">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          {t("saved.privacy")}
        </p>
      </header>

      {saved.length === 0 ? (
        <div className="space-y-2 rounded-xl border border-sand bg-surface p-4">
          <p>{t("saved.empty")}</p>
          <Link to="/check" className="inline-flex min-h-11 items-center font-semibold text-primary underline">
            {t("saved.start")}
          </Link>
        </div>
      ) : (
        <>
          <ul className="space-y-3">
            {saved.map((s) => (
              <li key={s.id} className="space-y-2 rounded-xl border border-sand bg-surface p-4">
                <p className="text-sm text-muted">
                  {new Date(s.savedAt).toLocaleString(i18n.language, { dateStyle: "medium", timeStyle: "short" })}
                </p>
                <p className="font-semibold">{s.meds.map((m) => m.text).join(", ")}</p>
                <ul className="flex flex-wrap gap-2 text-sm">
                  <Chip icon="warning" ink="text-sev-major-ink" text={t("saved.attention", { count: s.summary.needsAttention })} />
                  <Chip icon="alert" ink="text-sev-moderate-ink" text={t("saved.worth", { count: s.summary.worthChecking })} />
                  {s.summary.alerts > 0 && (
                    <Chip icon="stop" ink="text-sev-contraindicated" text={t("saved.alerts", { count: s.summary.alerts })} />
                  )}
                </ul>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      restore(s.meds, s.context);
                      navigate("/results");
                    }}
                    className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white hover:bg-primary-hover"
                  >
                    {t("saved.open")}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteSaved(s.id)}
                    className="min-h-11 rounded-lg border border-border-strong px-4"
                    aria-label={t("saved.deleteOne", { date: new Date(s.savedAt).toLocaleDateString(i18n.language) })}
                  >
                    {t("saved.delete")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">{t("saved.rerunNote")}</p>
          {confirmAll ? (
            <div role="alertdialog" aria-label={t("saved.deleteAll")} className="flex flex-wrap items-center gap-2 rounded-xl border border-sand bg-surface p-3">
              <p className="w-full">{t("saved.confirmAll")}</p>
              <button type="button" onClick={() => { deleteAllSaved(); setConfirmAll(false); }}
                      className="min-h-11 rounded-lg bg-sev-contraindicated px-4 font-semibold text-white">
                {t("saved.deleteAllYes")}
              </button>
              <button type="button" onClick={() => setConfirmAll(false)} className="min-h-11 rounded-lg border border-border-strong px-4">
                {t("saved.cancel")}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmAll(true)} className="min-h-11 font-medium text-primary underline">
              {t("saved.deleteAll")}
            </button>
          )}
        </>
      )}
    </section>
  );
}

function Chip({ icon, ink, text }: { icon: "warning" | "alert" | "stop"; ink: string; text: string }) {
  return (
    <li className="inline-flex items-center gap-1.5 rounded-full bg-cream px-2.5 py-1">
      <span className={ink}>
        <Icon name={icon} />
      </span>
      {text}
    </li>
  );
}
