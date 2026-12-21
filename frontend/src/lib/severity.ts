/** "Do not combine" is wrong for one medicine that does not suit the patient (condition, allergy). */
export const severityKey = (f: { type: string; severity: string }): string =>
  f.severity === "contraindicated" && (f.type === "context" || f.type === "allergy") ? "severity.unsuitable" : `severity.${f.severity}`;
