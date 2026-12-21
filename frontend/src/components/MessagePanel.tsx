import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { CheckResponse } from "../lib/api";
import { useMedications } from "../lib/medications";
import { forMessage, prescriberMessage } from "../lib/message";
import { useReview } from "../lib/review";
import { useRole } from "../lib/role";

/** A question for the prescriber, written from the sourced findings, to copy or send. */
export function MessagePanel({ data, review }: { data: CheckResponse; review: string }) {
  const { t } = useTranslation();
  const { meds, context } = useMedications();
  const role = useRole();
  const { answers } = useReview(review);
  const [copied, setCopied] = useState<string | null>(null);
  const findings = forMessage(data.findings, answers);
  const text = findings.length ? prescriberMessage(data, findings, meds, context, role, t) : "";
  return (
    <details className="rounded-xl border-2 border-primary bg-surface print:hidden">
      <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold text-primary">
        {t("message.title")}
      </summary>
      <div className="space-y-3 border-t border-sand p-4">
        <p className="text-sm text-muted">{t("message.help")}</p>
        {findings.length === 0 ? (
          <p className="text-sm">{t("message.empty")}</p>
        ) : (
          <>
            <section aria-label={t("message.title")}>
              <pre className="rounded-lg bg-cream p-3 font-sans text-sm break-words whitespace-pre-wrap">{text}</pre>
            </section>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    setCopied(text);
                  } catch {
                    setCopied(null);
                  }
                }}
              >
                {copied === text ? t("message.copied") : t("message.copy")}
              </button>
              {typeof navigator.share === "function" && (
                <button
                  type="button"
                  className="min-h-11 rounded-lg border border-primary px-4 font-semibold text-primary"
                  onClick={() => void navigator.share({ text }).catch(() => undefined)}
                >
                  {t("share.send")}
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </details>
  );
}
