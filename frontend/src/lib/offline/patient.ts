import type { Allergy, PatientSummary } from "../api";
import { format } from "./engine";
import type { PatientPack } from "./pack";

/**
 * Port of backend build_context (app/services/check_service.py) and app/core/patient: what the
 * form answers mean for the check, and the sentence that tells the user what was assumed. Kept in
 * step with Python by the "patient_cases" in the shared test vectors.
 */

/** The /check request's context (see lib/patient.ts apiContext). */
export interface RequestContext {
  age_group?: "child" | "adult" | "older" | null;
  pregnant?: boolean;
  renal?: boolean;
  hepatic?: boolean;
  allergies?: Allergy[];
  age_years?: number | null;
  sex?: "female" | "male" | "other" | null;
  pregnancy?: "no" | "yes" | "unknown" | null;
  breastfeeding?: boolean | null;
  kidney?: "no" | "yes" | "unknown" | null;
  liver?: "no" | "yes" | "unknown" | null;
  creatinine_mg_dl?: number | null;
  conditions?: string[];
}

export interface OfflinePatient {
  active: Set<string>;
  allergies: Allergy[];
  conditions: { key: string; when: string; medrt: string[] }[];
}

export function buildOfflinePatient(
  c: RequestContext,
  pack: PatientPack,
): { patient: OfflinePatient; summary: PatientSummary } {
  const text = pack.summary_text;
  const assumptions: string[] = [];
  const age = c.age_years ?? null;
  const ageGroup = age === null ? c.age_group : age < 18 ? "child" : age >= 65 ? "older" : "adult";

  let egfr: number | null = null;
  let egfrNote: string | null = null;
  if (c.creatinine_mg_dl != null) {
    egfr = age !== null && c.sex ? egfrCkdEpi2021(c.creatinine_mg_dl, age, c.sex) : null;
    egfrNote =
      egfr === null
        ? text.egfr_not_calculated
        : format(text.egfr, {
            egfr: roundHalfEven(egfr),
            creatinine: String(Number(c.creatinine_mg_dl.toPrecision(6))),
          });
  }

  const active = new Set<string>();
  if (c.pregnant || c.pregnancy === "yes" || c.pregnancy === "unknown") active.add("pregnancy");
  if (c.pregnancy === "unknown") assumptions.push(text.pregnancy_unknown);
  // A measured eGFR answers "don't know"; otherwise "don't know" is checked as if impaired.
  const kidneyUnknown = c.kidney === "unknown" && egfr === null;
  let renal = Boolean(c.renal) || c.kidney === "yes" || kidneyUnknown;
  if (kidneyUnknown) assumptions.push(text.kidney_unknown);
  if (egfr !== null && egfr < pack.reduced_egfr && !renal) {
    renal = true;
    assumptions.push(format(text.egfr_low, { limit: String(pack.reduced_egfr) }));
  }
  if (renal) active.add("renal");
  if (c.hepatic || c.liver === "yes" || c.liver === "unknown") active.add("hepatic");
  if (c.liver === "unknown") assumptions.push(text.liver_unknown);
  if (ageGroup === "child") active.add("paediatric");
  if (ageGroup === "older") active.add("geriatric");

  const catalogue = new Map(pack.groups.flatMap((g) => g.conditions.map((x) => [x.key, x] as const)));
  const conditions = (c.conditions ?? []).map((key) => {
    const found = catalogue.get(key);
    // Never drop a condition silently: the offline data is older than the app.
    if (!found) throw new Error(`condition ${key} is not in the offline data`);
    return { key, when: found.when, medrt: found.medrt };
  });
  if (c.breastfeeding) conditions.push({ key: "breastfeeding", ...pack.breastfeeding });
  if (age !== null) {
    for (const a of pack.ages) {
      if (a.min <= age && age <= a.max) conditions.push({ key: `age:${a.min}-${a.max}`, when: a.when, medrt: a.medrt });
    }
  }

  const allergies = c.allergies ?? [];
  const checked = [...[...active].sort().map((k) => pack.context_when[k]!), ...conditions.map((x) => x.when)];
  if (allergies.length) checked.push(text.allergies);
  return {
    patient: { active, allergies, conditions },
    summary: { checked_for: [...new Set(checked)], egfr, egfr_note: egfrNote, assumptions },
  };
}

/** Race-free CKD-EPI 2021 (Inker et al., N Engl J Med 2021); adults, female/male only. */
export function egfrCkdEpi2021(creatinine: number, age: number, sex: string): number | null {
  if (age < 18 || (sex !== "female" && sex !== "male") || creatinine <= 0) return null;
  const female = sex === "female";
  const ratio = creatinine / (female ? 0.7 : 0.9);
  const egfr =
    142 *
    Math.min(ratio, 1) ** (female ? -0.241 : -0.302) *
    Math.max(ratio, 1) ** -1.2 *
    0.9938 ** age *
    (female ? 1.012 : 1);
  return Number(egfr.toFixed(1));
}

/** Python's f"{x:.0f}": an exact half goes to the even number. */
function roundHalfEven(x: number): string {
  const floor = Math.floor(x);
  return String(x - floor === 0.5 ? floor + (floor % 2) : Math.round(x));
}
