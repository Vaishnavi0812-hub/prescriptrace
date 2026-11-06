import { useState } from "react";
import { useTranslation } from "react-i18next";

import type { ChecklistItem } from "../lib/api";
import { Icon } from "./Severity";

type Answer = "ok" | "wrong" | "unsure";

/** Go through the pack-inspection checklist one step at a time. Answers stay on this screen
 *  (nothing is saved). The summary never says a pack is fake or genuine: it says what to do
 *  if something looked wrong. */
export function InspectWizard({ items, onClose }: { items: ChecklistItem[]; onClose?: () => void }) {
  const { t } = useTranslation();
  const [answers, setAnswers] = useState<Answer[]>([]);
  const step = answers.length;
  const done = step >= items.length;
  const item = items[step];
  const wrong = answers.filter((a) => a === "wrong").length;
  const unsure = answers.filter((a) => a === "unsure").length;

  return (
    <section aria-labelledby="inspect-h" className="space-y-3 rounded-xl border-2 border-primary bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="inspect-h" className="font-semibold">{t("inspect.title")}</h2>
        {onClose && (
          <button type="button" onClick={onClose} className="min-h-11 px-2 text-sm text-muted underline">
            {t("inspect.close")}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2" aria-hidden="true">
        {items.map((_, i) => (
          <span key={i} className={`h-2 flex-1 rounded-full ${i < step ? (answers[i] === "wrong" ? "bg-sev-contraindicated" : answers[i] === "unsure" ? "bg-sev-moderate" : "bg-primary") : "bg-sand"}`} />
        ))}
      </div>
      <p className="text-sm text-muted" role="status">
        {done ? t("inspect.finished") : t("inspect.progress", { step: step + 1, total: items.length })}
      </p>

      {!done && item ? (
        <div className="space-y-3">
          <p className="text-lg font-semibold">{item.check}</p>
          <p className="text-sm">{item.why}</p>
          <p className="text-xs text-muted">
            {t("checklist.source")}: {item.source_url ? (
              <a href={item.source_url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center underline">{item.source}</a>
            ) : item.source}
          </p>
          <div className="grid gap-2">
            {(["ok", "wrong", "unsure"] as const).map((a) => (
              <button key={a} type="button" onClick={() => setAnswers([...answers, a])}
                      className={`flex min-h-12 items-center gap-2 rounded-lg border px-4 text-left font-medium ${a === "ok" ? "border-primary" : "border-border-strong"}`}>
                <Icon name={a === "ok" ? "check" : a === "wrong" ? "stop" : "question"} />
                {t(`inspect.answer.${a}`)}
              </button>
            ))}
          </div>
          {step > 0 && (
            <button type="button" onClick={() => setAnswers(answers.slice(0, -1))} className="min-h-11 text-sm text-primary underline">
              {t("inspect.back")}
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2" aria-live="polite">
          {wrong > 0 ? (
            <p className="flex items-start gap-2 rounded-lg bg-sev-contraindicated/10 p-3 font-semibold">
              <Icon name="stop" className="mt-0.5 h-5 w-5 shrink-0 text-sev-contraindicated" />
              {t("inspect.wrong", { count: wrong })}
            </p>
          ) : unsure > 0 ? (
            <p className="flex items-start gap-2 rounded-lg bg-sev-moderate/15 p-3 font-semibold">
              <Icon name="question" className="mt-0.5 h-5 w-5 shrink-0" />
              {t("inspect.unsure", { count: unsure })}
            </p>
          ) : (
            <p className="flex items-start gap-2 rounded-lg bg-primary/10 p-3 font-semibold">
              <Icon name="check" className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
              {t("inspect.allOk")}
            </p>
          )}
          <p className="text-sm">{wrong > 0 || unsure > 0 ? t("inspect.considerWrong") : t("inspect.notProof")}</p>
          <ul className="space-y-1 text-sm">
            {items.map((it, i) => (
              <li key={it.id} className="flex items-start gap-2">
                <Icon name={answers[i] === "ok" ? "check" : answers[i] === "wrong" ? "stop" : "question"} className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{it.check}: {t(`inspect.answer.${answers[i] ?? "unsure"}`)}</span>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setAnswers([])} className="min-h-11 text-sm font-medium text-primary underline">
            {t("inspect.again")}
          </button>
        </div>
      )}
    </section>
  );
}
