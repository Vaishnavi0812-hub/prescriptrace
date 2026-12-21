import type { PatientContext } from "../lib/api";

/** A complete patient profile (healthy adult) so tests about other flows can reach the check. */
export const COMPLETE_PROFILE: PatientContext = {
  age_group: null,
  pregnant: false,
  renal: false,
  hepatic: false,
  allergies: [],
  no_allergies: true,
  age_years: 40,
  sex: "male",
  pregnancy: null,
  breastfeeding: null,
  kidney: "no",
  liver: "no",
  creatinine_mg_dl: null,
  conditions: [],
  no_conditions: true,
};

const KEY = "prescriptrace.session.v1";

/** Store a complete profile in the session (keeps any medicines already stored). */
export function seedPatient(context: Partial<PatientContext> = {}): void {
  const current = JSON.parse(sessionStorage.getItem(KEY) ?? '{"meds":[]}') as { meds: unknown[] };
  sessionStorage.setItem(KEY, JSON.stringify({ meds: current.meds ?? [], context: { ...COMPLETE_PROFILE, ...context } }));
}
