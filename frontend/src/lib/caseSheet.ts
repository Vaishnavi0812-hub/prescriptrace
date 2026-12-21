import type { CheckResponse, Evidence, Finding, IngredientProfile, PatientContext } from "./api";

import { severityKey } from "./severity";

type T = (key: string, values?: Record<string, unknown>) => string;

/** A case study sheet: headings with lines. The same content is shown, copied and downloaded. */
export interface Section {
  heading: string;
  ordered?: boolean;
  lines: string[];
}

const QUOTE_LIMIT = 280;
const RANK = ["contraindicated", "major", "moderate"];
const refKey = (e: Evidence) => `${e.dataset}|${e.record_id}`;

/**
 * Facts for a student's case presentation, from the check and its sources only (rule 3). What the
 * app has no data for (indication, dose, monitoring) is listed as work for the student, never
 * filled in.
 */
export function caseSheet(
  data: CheckResponse,
  context: PatientContext,
  classes: Map<string, IngredientProfile["classes"]>,
  t: T,
): Section[] {
  const problems = data.findings
    .filter((f) => RANK.includes(f.severity))
    .sort((a, b) => RANK.indexOf(a.severity) - RANK.indexOf(b.severity));
  const refs: Evidence[] = [];
  const cite = (f: Finding) =>
    f.evidence
      .map((e) => {
        let i = refs.findIndex((r) => refKey(r) === refKey(e));
        if (i < 0) i = refs.push(e) - 1;
        return `[${i + 1}]`;
      })
      .join("");

  const patient = [t("message.patient", { age: context.age_years ?? "-", sex: context.sex ? t(`patient.${context.sex}`) : "-" })];
  if (data.patient?.checked_for.length) patient.push(t("patient.checkedFor", { list: data.patient.checked_for.join("; ") }));
  if (data.patient?.egfr_note) patient.push(data.patient.egfr_note);
  if (context.allergies?.length) patient.push(t("message.allergies", { names: context.allergies.map((a) => a.label).join(", ") }));

  const medicines = data.medicines.map((m) => {
    const parts = m.ingredients.map((i) => {
      // The FDA class when there is one; ATC also lists every combination product a drug is in.
      const all = classes.get(i.rxcui) ?? [];
      const epc = all.filter((c) => c.source === "EPC");
      const names = (epc.length ? epc.slice(0, 2) : all.filter((c) => c.source === "ATC").slice(0, 1)).map((c) => c.name);
      return `${i.name} (${names.length ? names.join(", ") : t("case.noClass")})`;
    });
    return `${m.text}: ${parts.join(" + ")}`;
  });

  const listed = problems.map((f) => {
    const quote = f.severity === "moderate" ? null : f.evidence.find((e) => e.dataset === "openfda_label" && e.quote)?.quote;
    const short = quote && quote.length > QUOTE_LIMIT ? `${quote.slice(0, QUOTE_LIMIT)}…` : quote;
    return `${f.title}: ${t(severityKey(f))}. ${f.simple} ${cite(f)}${short ? ` ${t("case.labelSays", { quote: short })}` : ""}`;
  });
  const left = data.findings.length - problems.length;
  if (left > 0) listed.push(t("case.leftOut", { count: left }));

  return [
    { heading: t("case.patient"), lines: patient },
    { heading: t("case.medicines"), ordered: true, lines: medicines },
    { heading: t("case.problems"), ordered: true, lines: listed.length ? listed : [t("case.noProblems")] },
    { heading: t("case.yours"), lines: ["why", "dose", "monitor", "advice", "plan"].map((k) => t(`case.todo.${k}`)) },
    {
      heading: t("case.references"),
      ordered: true,
      lines: refs.map((e) => [e.dataset_name, e.dataset_version, `${t("results.record")} ${e.record_id}`, e.url].filter(Boolean).join(", ")),
    },
  ].filter((s) => s.lines.length > 0);
}

export const sheetText = (title: string, sections: Section[], foot: string): string =>
  [title, ...sections.map((s) => [s.heading.toUpperCase(), ...s.lines.map((l, i) => `${s.ordered ? `${i + 1}.` : "-"} ${l}`)].join("\n")), foot].join("\n\n");

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** An HTML page that Word and Google Docs open, so the student can finish it there. */
export function sheetHtml(title: string, sections: Section[], foot: string): string {
  const body = sections
    .map((s) => {
      const tag = s.ordered ? "ol" : "ul";
      return `<h2>${esc(s.heading)}</h2><${tag}>${s.lines.map((l) => `<li>${esc(l)}</li>`).join("")}</${tag}>`;
    })
    .join("");
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body><h1>${esc(title)}</h1>${body}<p><i>${esc(foot)}</i></p></body></html>`;
}

/** Made-up patients for a quick start. Only the inputs are written here: every answer comes from
 *  the same check as any other list. */
export interface SampleCase {
  key: string;
  medicines: string[];
  context: Partial<PatientContext>;
}
export const SAMPLES: SampleCase[] = [
  { key: "bleeding", medicines: ["Warf 5", "Brufen 400", "omeprazole"], context: { age_years: 68, sex: "male" } },
  { key: "pregnancy", medicines: ["Telma 40", "paracetamol", "folic acid"], context: { age_years: 28, sex: "female", pregnancy: "yes", breastfeeding: false } },
  { key: "asthma", medicines: ["propranolol", "salbutamol", "Ecosprin 75"], context: { age_years: 45, sex: "male", conditions: ["asthma"], no_conditions: false } },
];
export const SAMPLE_PATIENT: PatientContext = {
  age_group: null, pregnant: false, renal: false, hepatic: false, allergies: [], no_allergies: true,
  pregnancy: null, breastfeeding: null, kidney: "no", liver: "no", creatinine_mg_dl: null, conditions: [], no_conditions: true,
};
