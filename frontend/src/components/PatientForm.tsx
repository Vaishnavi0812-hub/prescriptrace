import { useQuery } from "@tanstack/react-query";
import { useId } from "react";
import { useTranslation } from "react-i18next";

import { fetchConditions, type PatientContext, type SearchHit, type YesNoUnknown } from "../lib/api";
import { useMedications } from "../lib/medications";
import { asksBreastfeeding, asksPregnancy } from "../lib/patient";
import { isNetworkError, loadKnowledge } from "../lib/offline/store";
import { DrugSearch } from "./DrugSearch";

/**
 * Required patient details (ADR-026). Clinical facts only: no names or ID numbers. Every answer
 * changes what is checked; "Don't know" is allowed and shows those warnings just in case.
 */
export function PatientForm() {
  const { t } = useTranslation();
  const { context, setContext } = useMedications();
  const set = (patch: Partial<PatientContext>) => setContext({ ...context, ...patch });
  const ids = { age: useId(), creat: useId() };
  const conditions = useConditions();
  const selected = new Set(context.conditions ?? []);
  const allergies = context.allergies ?? [];

  const toggleCondition = (key: string, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(key);
    else next.delete(key);
    set({ conditions: [...next], no_conditions: on ? false : context.no_conditions });
  };
  const addAllergy = (hit: SearchHit) => {
    if (allergies.some((a) => a.ingredients.join("+") === hit.ingredients.join("+")) || allergies.length >= 10) return;
    set({ allergies: [...allergies, { label: hit.label, ingredients: hit.ingredients }], no_allergies: false });
  };

  return (
    <section aria-labelledby="patient-heading" className="space-y-5 rounded-xl border border-sand bg-surface p-4">
      <div>
        <h2 id="patient-heading" className="text-lg font-semibold">
          {t("patient.title")}
        </h2>
        <p className="text-sm text-muted">{t("patient.why")}</p>
        <p className="text-sm text-muted">{t("patient.privacy")}</p>
      </div>

      {/* 1. Age and sex */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor={ids.age} className="mb-1 block font-medium">
            {t("patient.age")}
          </label>
          <input
            id={ids.age}
            type="number"
            inputMode="numeric"
            min={0}
            max={125}
            value={context.age_years ?? ""}
            onChange={(e) => {
              const n = e.target.value === "" ? null : Math.max(0, Math.min(125, Math.round(Number(e.target.value))));
              set({ age_years: Number.isFinite(n) ? n : null });
            }}
            className="min-h-11 w-full rounded-lg border border-border-strong px-3"
          />
          <p className="mt-1 text-xs text-muted">{t("patient.ageHint")}</p>
        </div>
        <Choice
          legend={t("patient.sex")}
          name="sex"
          value={context.sex ?? null}
          options={[
            ["female", t("patient.female")],
            ["male", t("patient.male")],
            ["other", t("patient.other")],
          ]}
          onChange={(v) => set({ sex: v as PatientContext["sex"] })}
        />
      </div>

      {/* 2. Pregnancy and breastfeeding (asked only when they can apply) */}
      {asksPregnancy(context) && (
        <Choice
          legend={t("patient.pregnant")}
          name="pregnancy"
          value={context.pregnancy ?? null}
          options={yesNoUnknown(t, "patient.notSure")}
          onChange={(v) => set({ pregnancy: v as YesNoUnknown })}
        />
      )}
      {asksBreastfeeding(context) && (
        <Choice
          legend={t("patient.breastfeeding")}
          name="breastfeeding"
          value={context.breastfeeding == null ? null : context.breastfeeding ? "yes" : "no"}
          options={[
            ["no", t("patient.no")],
            ["yes", t("patient.yes")],
          ]}
          onChange={(v) => set({ breastfeeding: v === "yes" })}
        />
      )}

      {/* 3. Kidney and liver */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Choice
            legend={t("patient.kidney")}
            name="kidney"
            value={context.kidney ?? null}
            options={yesNoUnknown(t, "patient.dontKnow")}
            onChange={(v) => set({ kidney: v as YesNoUnknown })}
          />
          <label htmlFor={ids.creat} className="block text-sm font-medium">
            {t("patient.creatinine")}
          </label>
          <input
            id={ids.creat}
            type="number"
            inputMode="decimal"
            step="0.1"
            min={0.1}
            max={25}
            value={context.creatinine_mg_dl ?? ""}
            onChange={(e) => {
              const n = e.target.value === "" ? null : Number(e.target.value);
              set({ creatinine_mg_dl: n != null && Number.isFinite(n) && n > 0 && n <= 25 ? n : null });
            }}
            className="min-h-11 w-full rounded-lg border border-border-strong px-3"
          />
          <p className="text-xs text-muted">{t("patient.creatinineHint")}</p>
        </div>
        <Choice
          legend={t("patient.liver")}
          name="liver"
          value={context.liver ?? null}
          options={yesNoUnknown(t, "patient.dontKnow")}
          onChange={(v) => set({ liver: v as YesNoUnknown })}
        />
      </div>

      {/* 4. Health conditions */}
      <fieldset className="space-y-2">
        <legend className="font-medium">{t("patient.conditions")}</legend>
        <p className="text-sm text-muted">{t("patient.conditionsHint")}</p>
        {conditions.isError && <p className="text-sm text-sev-major-ink">{t("patient.conditionsOffline")}</p>}
        {conditions.isPending && <p className="text-sm text-muted">{t("patient.loading")}</p>}
        {(conditions.data?.groups ?? []).map((g) => {
          const count = g.conditions.filter((c) => selected.has(c.key)).length;
          return (
            <details key={g.key} className="rounded-lg border border-sand" open={count > 0}>
              <summary className="flex min-h-11 cursor-pointer items-center px-3 font-medium">
                {g.label}
                {count > 0 && (
                  <span className="ml-2 rounded-full bg-primary/10 px-2 text-sm text-primary">
                    {t("patient.selected", { count })}
                  </span>
                )}
              </summary>
              <div className="space-y-1 border-t border-sand px-3 py-2">
                {g.conditions.map((c) => (
                  <label key={c.key} className="flex min-h-11 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selected.has(c.key)}
                      onChange={(e) => toggleCondition(c.key, e.target.checked)}
                      className="h-5 w-5 shrink-0 accent-primary"
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            </details>
          );
        })}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
          <input
            type="checkbox"
            checked={Boolean(context.no_conditions)}
            onChange={(e) => set({ no_conditions: e.target.checked, conditions: e.target.checked ? [] : context.conditions })}
            className="h-5 w-5 shrink-0 accent-primary"
          />
          {t("patient.noConditions")}
        </label>
      </fieldset>

      {/* 5. Allergies */}
      <section aria-labelledby="allergy-heading" className="space-y-2">
        <h3 id="allergy-heading" className="font-medium">
          {t("context.allergies")}
        </h3>
        <p className="text-sm text-muted">{t("context.allergyHint")}</p>
        {allergies.length > 0 && (
          <ul className="flex flex-wrap gap-2">
            {allergies.map((a) => (
              <li key={a.ingredients.join("+")} className="flex items-center gap-1 rounded-full border border-accent bg-accent/10 pl-3">
                <span>{a.label}</span>
                <button
                  type="button"
                  onClick={() => set({ allergies: allergies.filter((x) => x !== a) })}
                  aria-label={t("context.removeAllergy", { name: a.label })}
                  className="flex h-11 w-11 items-center justify-center rounded-full text-lg hover:bg-accent/20"
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {!context.no_allergies && (
          <DrugSearch onPick={addAllergy} onType={() => undefined} typedHint={false} label={t("context.addAllergy")} />
        )}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 font-medium">
          <input
            type="checkbox"
            checked={Boolean(context.no_allergies)}
            disabled={allergies.length > 0}
            onChange={(e) => set({ no_allergies: e.target.checked })}
            className="h-5 w-5 shrink-0 accent-primary"
          />
          {t("patient.noAllergies")}
        </label>
      </section>
    </section>
  );
}

/** The condition list for the form (cached for the session; shared with the Check page). */
export function useConditions() {
  return useQuery({
    queryKey: ["patient-conditions"],
    queryFn: async ({ signal }) => {
      try {
        return await fetchConditions(signal);
      } catch (e) {
        // No connection: the same list is in the saved offline data (ADR-027).
        const kb = isNetworkError(e) ? await loadKnowledge() : null;
        if (!kb?.pack.patient) throw e;
        return { groups: kb.pack.patient.groups, source: "offline" };
      }
    },
    staleTime: Infinity,
    retry: 1,
    networkMode: "always", // the saved data can answer without a network
  });
}

function yesNoUnknown(t: (k: string) => string, unknownKey: string): [string, string][] {
  return [
    ["no", t("patient.no")],
    ["yes", t("patient.yes")],
    ["unknown", t(unknownKey)],
  ];
}

function Choice({
  legend,
  name,
  value,
  options,
  onChange,
}: {
  legend: string;
  name: string;
  value: string | null;
  options: [string, string][];
  onChange: (value: string) => void;
}) {
  return (
    <fieldset>
      <legend className="mb-1 font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, label]) => (
          <label
            key={v}
            className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border px-3 ${
              value === v ? "border-primary bg-primary/10" : "border-border-strong"
            }`}
          >
            <input
              type="radio"
              name={name}
              checked={value === v}
              onChange={() => onChange(v)}
              className="h-4 w-4 accent-primary"
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
