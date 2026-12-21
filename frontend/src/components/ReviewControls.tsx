import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import type { Finding } from "../lib/api";
import { finishReview, setReview, useReview, type Decision, type Known } from "../lib/review";
import { Icon } from "./Severity";

const KNOWN: Known[] = ["known", "new"];
const DECISIONS: Decision[] = ["ask", "asked", "no_action"];

/** The professional's own judgement on one warning: did they know it, and what will they do? */
export function ReviewControls({ finding, review }: { finding: Finding; review: string }) {
  const { t } = useTranslation();
  const { answers, finished } = useReview(review);
  const answer = answers[finding.id] ?? {};
  const row = <V extends string>(label: string, options: V[], value: V | undefined, pick: (v: V) => void) => (
    <div role="group" aria-label={`${label} ${finding.title}`}>
      <p className="text-sm font-medium" aria-hidden="true">{label}</p>
      <div className="mt-1 flex flex-wrap gap-2">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            disabled={finished}
            aria-pressed={value === o}
            onClick={() => pick(o)}
            className={`min-h-11 rounded-lg border px-3 text-sm ${
              value === o ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border-strong"
            }`}
          >
            {t(`review.${o}`)}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <div className="mt-3 border-t border-sand pt-3">
      <div className="space-y-2 print:hidden">
        {row(t("review.knownQuestion"), KNOWN, answer.known, (known) => setReview(review, finding.id, { known }))}
        {row(t("review.decisionQuestion"), DECISIONS, answer.decision, (decision) =>
          setReview(review, finding.id, { decision }),
        )}
      </div>
      {/* On paper: the record of what was decided. */}
      <p className="hidden text-sm print:block">
        {t("review.printed", { decision: answer.decision ? t(`review.${answer.decision}`) : t("review.notReviewed") })}
      </p>
    </div>
  );
}

/** Closes the review and adds its counts (numbers only) to this device's totals. */
export function FinishReview({ findings, review }: { findings: Finding[]; review: string }) {
  const { t } = useTranslation();
  const { answers, finished } = useReview(review);
  const done = findings.filter((f) => answers[f.id]?.known).length;
  return (
    <section aria-labelledby="finish-h" className="space-y-2 rounded-xl border border-sand bg-surface p-4 print:hidden">
      <h2 id="finish-h" className="font-semibold">{t("review.title")}</h2>
      <p className="text-sm text-muted">{t("review.help")}</p>
      <p className="text-sm" role="status">{t("review.progress", { done, total: findings.length })}</p>
      {finished ? (
        <p className="flex items-center gap-1.5 text-sm font-medium text-primary">
          <Icon name="check" /> {t("review.finished")}{" "}
          <Link to="/about" className="inline-flex min-h-11 items-center underline">{t("review.seeUsage")}</Link>
        </p>
      ) : (
        <button
          type="button"
          disabled={done === 0}
          onClick={() => finishReview(review)}
          className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white disabled:opacity-50"
        >
          {t("review.finish")}
        </button>
      )}
    </section>
  );
}
