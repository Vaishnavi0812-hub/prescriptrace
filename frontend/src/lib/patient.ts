import type { PatientContext } from "./api";

/**
 * The patient profile is required before a check (ADR-026). Only clinical facts, never names or
 * ID numbers. "Don't know" is a valid answer: the server then shows those warnings just in case.
 */

export type MissingField = "age" | "sex" | "pregnancy" | "breastfeeding" | "kidney" | "liver" | "conditions" | "allergies";

export const asksPregnancy = (c: PatientContext): boolean =>
  c.sex === "female" && c.age_years != null && c.age_years >= 10 && c.age_years <= 55;

export const asksBreastfeeding = (c: PatientContext): boolean =>
  c.sex === "female" && c.age_years != null && c.age_years >= 12 && c.age_years <= 55;

/** What still has to be answered (empty = ready). `conditionsAvailable` is false when the
 *  condition list could not be loaded (offline), so that question cannot block the check. */
export function missingFields(c: PatientContext, conditionsAvailable = true): MissingField[] {
  const out: MissingField[] = [];
  if (c.age_years == null) out.push("age");
  if (!c.sex) out.push("sex");
  if (asksPregnancy(c) && !c.pregnancy) out.push("pregnancy");
  if (asksBreastfeeding(c) && c.breastfeeding == null) out.push("breastfeeding");
  if (!c.kidney) out.push("kidney");
  if (!c.liver) out.push("liver");
  if (conditionsAvailable && !(c.conditions?.length || c.no_conditions)) out.push("conditions");
  if (!((c.allergies?.length ?? 0) > 0 || c.no_allergies)) out.push("allergies");
  return out;
}

/** The request body for /check: profile answers only (form bookkeeping is left out). */
export function apiContext(c: PatientContext): Record<string, unknown> {
  const female = c.sex === "female";
  return {
    age_group: c.age_group ?? null,
    pregnant: c.pregnant,
    renal: c.renal,
    hepatic: c.hepatic,
    allergies: c.allergies ?? [],
    age_years: c.age_years ?? null,
    sex: c.sex ?? null,
    pregnancy: female && asksPregnancy(c) ? (c.pregnancy ?? null) : null,
    breastfeeding: female && asksBreastfeeding(c) ? c.breastfeeding === true : false,
    kidney: c.kidney ?? null,
    liver: c.liver ?? null,
    creatinine_mg_dl: c.creatinine_mg_dl ?? null,
    conditions: c.no_conditions ? [] : (c.conditions ?? []),
  };
}

/** True when any patient detail was given (used to say an offline check ignored them). */
export const hasPatientDetails = (c: PatientContext): boolean =>
  Boolean(
    c.age_group || c.pregnant || c.renal || c.hepatic || c.allergies?.length || c.age_years != null || c.sex ||
      c.kidney || c.liver || c.conditions?.length,
  );
