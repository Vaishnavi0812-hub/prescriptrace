import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router-dom";

import { DrugSearch } from "./DrugSearch";
import { LivePreview } from "./LivePreview";
import { MedicineCard } from "./MedicineCard";
import { PatientForm, useConditions } from "./PatientForm";
import { useMedications } from "../lib/medications";
import { missingFields } from "../lib/patient";
import { useRound } from "../lib/round";

/** A nurse changing a patient on the round must see whose list this is. */
function EditingNote() {
  const { t } = useTranslation();
  const { patients, editing } = useRound();
  const current = patients.find((p) => p.id === editing);
  return current ? (
    <p role="status" className="rounded-xl border-2 border-primary bg-primary/5 p-3 font-semibold">
      {t("round.editing", { number: current.number })}
    </p>
  ) : null;
}

/** The check itself: medicines, required patient details (ADR-026), run. On every home screen (ADR-029). */
export function CheckTool() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { meds, addPicked, addTyped, ready, clear, context } = useMedications();
  const waiting = meds.filter((m) => m.status !== "resolved").length;
  // The condition list may be unavailable offline; then that question cannot block the check.
  const conditions = useConditions();
  const missing = missingFields(context, !conditions.isError);

  return (
    <section className="space-y-5">
      <EditingNote />
      <DrugSearch onPick={addPicked} onType={addTyped} />

      <div className="grid grid-cols-2 gap-2">
        <Link
          to="/scan"
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-primary px-3 text-center font-semibold text-primary hover:bg-primary/5"
        >
          {t("check.scan")}
        </Link>
        <Link
          to="/pack"
          className="flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-primary px-3 text-center font-semibold text-primary hover:bg-primary/5"
        >
          {t("check.scanPack")}
        </Link>
      </div>

      {meds.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border-strong p-6 text-center text-muted">
          {t("check.empty")}
        </p>
      ) : (
        <div>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-lg font-semibold">{t("check.listTitle", { count: meds.length })}</h2>
            <button type="button" onClick={clear} className="min-h-11 px-2 text-sm text-muted underline">
              {t("check.clear")}
            </button>
          </div>
          <ul className="space-y-3">
            {meds.map((m) => (
              <MedicineCard key={m.id} med={m} />
            ))}
          </ul>
        </div>
      )}

      <PatientForm />

      <div className="sticky bottom-0 -mx-4 border-t border-sand bg-cream/95 px-4 py-3 backdrop-blur">
        <LivePreview />
        <button
          type="button"
          disabled={!ready || missing.length > 0}
          onClick={() => navigate("/results")}
          className="mt-2 min-h-14 w-full rounded-xl bg-primary px-4 text-lg font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
        >
          {t("check.run")}
        </button>
        {ready && missing.length > 0 && (
          <p className="mt-1 text-center text-sm font-medium text-sev-major-ink" role="status">
            {t("patient.missing", { fields: missing.map((f) => t(`patient.field.${f}`)).join(", ") })}
          </p>
        )}
        {meds.length > 0 && waiting > 0 && (
          <p className="mt-1 text-center text-sm text-muted" role="status">
            {t("check.waiting", { count: waiting })}
          </p>
        )}
      </div>
    </section>
  );
}
