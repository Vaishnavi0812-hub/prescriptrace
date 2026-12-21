import { useQueries } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { fetchProfile, type CheckResponse } from "../lib/api";
import { caseSheet, sheetHtml, sheetText } from "../lib/caseSheet";
import { useMedications } from "../lib/medications";

/** For students, on the results screen: the check written up as a case study, with references. */
export function CaseSheet({ data }: { data: CheckResponse }) {
  const { t } = useTranslation();
  const { context } = useMedications();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState("");
  const ids = [...new Set(data.medicines.flatMap((m) => m.ingredients.map((i) => i.rxcui)))];
  const profiles = useQueries({
    queries: ids.map((id) => ({
      queryKey: ["profile", id],
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchProfile(id, signal),
      staleTime: 10 * 60_000,
      enabled: open,
    })),
  });
  const loading = open && profiles.some((p) => p.isLoading);
  const classes = new Map(ids.map((id, i) => [id, profiles[i]?.data?.classes ?? []]));
  const title = t("case.sheetTitle", { date: new Date().toLocaleDateString() });
  const foot = t("case.foot");
  const sections = caseSheet(data, context, classes, t);
  const text = sheetText(title, sections, foot);

  const download = () => {
    const url = URL.createObjectURL(new Blob(["\ufeff", sheetHtml(title, sections, foot)], { type: "application/msword" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "case-study.doc";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)} className="rounded-xl border-2 border-primary bg-surface print:hidden">
      <summary className="flex min-h-14 cursor-pointer items-center px-4 text-lg font-semibold text-primary">{t("case.open")}</summary>
      <div className="space-y-4 border-t border-sand p-4">
        <p className="text-sm text-muted">{t("case.help")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={loading} onClick={download}
                  className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white disabled:opacity-60">
            {t("case.download")}
          </button>
          <button type="button" disabled={loading}
                  onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(text), () => setCopied(""))}
                  className="min-h-11 rounded-lg border border-primary px-4 font-semibold text-primary disabled:opacity-60">
            {copied === text ? t("case.copied") : t("case.copy")}
          </button>
        </div>
        <section aria-label={title} aria-busy={loading} className="space-y-4 rounded-lg bg-cream p-3 text-sm">
          <h2 className="text-base font-bold">{title}</h2>
          {sections.map((s) => {
            const List = s.ordered ? "ol" : "ul";
            return (
              <div key={s.heading}>
                <h3 className="font-semibold">{s.heading}</h3>
                <List className={`space-y-1 pl-5 ${s.ordered ? "list-decimal" : "list-disc"}`}>
                  {s.lines.map((l) => <li key={l} className="wrap-anywhere">{l}</li>)}
                </List>
              </div>
            );
          })}
          <p className="text-muted">{foot}</p>
        </section>
      </div>
    </details>
  );
}
