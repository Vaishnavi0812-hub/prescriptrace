import type { CheckResponse, Finding, PatientContext } from "./api";
import { linkOf } from "./existing";
import type { Med } from "./medications";
import type { Review } from "./review";
import type { Role } from "./role";
import { severityKey } from "./severity";

type T = (key: string, values?: Record<string, unknown>) => string;

/** Warnings that go into the message: serious ones, unless the user said no action is needed. */
export function forMessage(findings: Finding[], answers: Record<string, Review>): Finding[] {
  return findings.filter(
    (f) =>
      answers[f.id]?.decision === "ask" ||
      ((f.severity === "contraindicated" || f.severity === "major") && !answers[f.id]?.decision),
  );
}

/**
 * A ready-to-send question for the prescriber in SBAR order (situation, background, assessment,
 * request). Built only from what was entered and the sourced findings: no free text is generated,
 * nothing is recommended, and the patient's name is never asked for here.
 */
export function prescriberMessage(
  data: CheckResponse,
  findings: Finding[],
  meds: Med[],
  context: PatientContext,
  role: Role,
  t: T,
): string {
  const names = (list: Med[]) => list.map((m) => m.text).join(", ");
  const existing = meds.filter((m) => m.existing);
  const fresh = meds.filter((m) => !m.existing);
  const lines = [t("message.nameLine"), "", t(`message.situation.${role}`, { count: findings.length })];

  lines.push("", t("message.background"));
  if (context.age_years != null) {
    lines.push(`- ${t("message.patient", { age: context.age_years, sex: context.sex ? t(`patient.${context.sex}`) : "-" })}`);
  }
  if (existing.length > 0) {
    if (fresh.length > 0) lines.push(`- ${t("message.newMeds", { names: names(fresh) })}`);
    lines.push(`- ${t("message.existingMeds", { names: names(existing) })}`);
  } else {
    lines.push(`- ${t("message.meds", { names: names(meds) })}`);
  }
  if (context.allergies?.length) {
    lines.push(`- ${t("message.allergies", { names: context.allergies.map((a) => a.label).join(", ") })}`);
  }
  if (data.patient?.egfr_note) lines.push(`- ${data.patient.egfr_note}`);

  lines.push("", t("message.assessment"));
  findings.forEach((f, i) => {
    const link = linkOf(f, meds) === "new-with-existing" ? ` (${t("existing.newWithExisting")})` : "";
    // Short names: "openFDA drug labels (FDA Structured ...)" -> "openFDA drug labels".
    const sources = [...new Set(f.evidence.map((e) => e.dataset_name.replace(/\s*\(.*$/, "")))].join(", ");
    lines.push(`${i + 1}. ${f.title}${link}: ${t(severityKey(f))}. ${f.simple}`);
    lines.push(`   ${t("message.source", { sources })}`);
  });

  lines.push("", t(`message.request.${role}`), "", t("message.footer"));
  return lines.join("\n");
}
