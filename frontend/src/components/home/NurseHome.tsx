import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import type { CheckResponse } from "../../lib/api";
import { useMedications } from "../../lib/medications";
import {
  clearRound, dueNow, givenAt, removePatient, setGiven, startEditing, timeOfDay, TIMES, toggleTime, useRound,
  type RoundPatient, type Time,
} from "../../lib/round";
import { checkItems, useCheck } from "../../lib/useCheck";
import { CheckTool } from "../CheckTool";
import { GivingChecklist } from "../GivingChecklist";
import { Icon } from "../Severity";
import { Stat } from "./Stat";

/** Nurse home: "who is due what now, is it safe to give, and what has already been given?" */
export function NurseHome() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { restore } = useMedications();
  const { patients } = useRound();
  const [time, setTime] = useState<Time>(timeOfDay);
  const due = patients.flatMap((p) => dueNow(p, time).map((m) => ({ p, m })));
  const done = due.filter(({ p, m }) => givenAt(p, m.id, time)).length;
  const unset = patients.reduce((n, p) => n + p.meds.filter((m) => !p.times[m.id]?.length).length, 0);

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("home.nurseTitle")}</h1>
        <p className="text-sm text-muted">{t("home.checkIntro")}</p>
        {patients.length > 0 && (
          <a href="#round" className="flex min-h-11 items-center text-sm font-medium text-primary underline">
            {t("home.roundLink", { count: due.length - done })}
          </a>
        )}
      </header>

      <CheckTool />

      <div id="round" className="space-y-1 border-t border-sand pt-6">
        <h2 className="text-2xl font-bold">{t("round.title")}</h2>
        <p className="text-sm text-muted">{t("round.intro")}</p>
        <p className="flex items-start gap-2 rounded-xl bg-sev-moderate/15 p-3 text-sm">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          {t("round.privacy")}
        </p>
      </div>

      <div role="group" aria-label={t("round.timeLabel")} className="grid grid-cols-4 gap-1">
        {TIMES.map((x) => (
          <button key={x} type="button" aria-pressed={time === x} onClick={() => setTime(x)}
                  className={`min-h-12 rounded-lg border px-1 text-sm ${time === x ? "border-primary bg-primary font-semibold text-white" : "border-border-strong bg-surface"}`}>
            {t(`round.time.${x}`)}
          </button>
        ))}
      </div>

      {patients.length > 0 && (
        <ul className="grid grid-cols-3 gap-2" aria-label={t("round.summary")}>
          <Stat icon="alert" ink="text-sev-moderate-ink" value={due.length - done} label={t("round.stat.due")} />
          <Stat icon="check" ink="text-primary" value={done} label={t("round.stat.given")} />
          <Stat icon="question" ink="text-muted" value={unset} label={t("round.stat.unset")} />
        </ul>
      )}

      {patients.length === 0 ? (
        <ol className="list-decimal space-y-1 rounded-xl border border-dashed border-border-strong py-4 pr-4 pl-9 text-muted">
          {(["one", "two", "three"] as const).map((k) => <li key={k}>{t(`round.steps.${k}`)}</li>)}
        </ol>
      ) : (
        <ul className="space-y-4">
          {patients.map((p) => (
            <PatientCard key={p.id} patient={p} time={time}
                         onOpen={(to) => { restore(p.meds, p.context, true); startEditing(p.id); navigate(to); }} />
          ))}
        </ul>
      )}

      {patients.length > 0 && <Handover patients={patients} time={time} />}
      <GivingChecklist />
    </div>
  );
}

/** Medicines named in a serious warning. */
const flagged = (data: CheckResponse | undefined): Set<string> =>
  new Set((data?.findings ?? []).filter((f) => f.severity === "contraindicated" || f.severity === "major").flatMap((f) => f.medicines));

function PatientCard({ patient: p, time, onOpen }: { patient: RoundPatient; time: Time; onOpen: (to: string) => void }) {
  const { t } = useTranslation();
  const { data, isError } = useCheck(checkItems(p.meds), p.context, true);
  const [setting, setSetting] = useState(p.meds.every((m) => !p.times[m.id]?.length));
  const [removing, setRemoving] = useState(false);
  const serious = flagged(data);
  const due = dueNow(p, time);
  const attention = data?.summary.needs_attention ?? 0;
  const heading = `round-${p.id}`;

  return (
    <li>
      <section aria-labelledby={heading} className="space-y-3 rounded-xl border border-sand bg-surface p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={heading} className="text-xl font-bold">{t("round.patient", { number: p.number })}</h3>
          <p className="text-sm text-muted">{t("message.patient", { age: p.context.age_years ?? "–", sex: p.context.sex ? t(`patient.${p.context.sex}`) : "–" })}</p>
        </div>
        {/* Safety status: never silent when it could not be checked. */}
        <p className={`flex items-start gap-1.5 text-sm font-semibold ${attention > 0 ? "text-sev-major-ink" : data ? "text-primary" : "text-muted"}`}>
          <Icon name={attention > 0 ? "warning" : data ? "check" : "question"} className="mt-0.5 h-4 w-4 shrink-0" />
          {data ? data.summary.headline : isError ? t("round.notChecked") : t("results.loading")}
          {data?.offline && ` (${t("offline.resultTitle")})`}
        </p>

        {due.length === 0 ? (
          <p className="text-sm text-muted">{t("round.nothingDue", { time: t(`round.time.${time}`) })}</p>
        ) : (
          <ul className="space-y-2">
            {due.map((m) => {
              const at = givenAt(p, m.id, time);
              return (
                <li key={m.id} className={`flex items-center justify-between gap-2 rounded-lg border p-2 ${at ? "border-primary bg-primary/5" : "border-border-strong"}`}>
                  <div className="min-w-0">
                    <p className="font-medium break-words">{m.text}</p>
                    {serious.has(m.id) && !at && (
                      <p className="flex items-center gap-1 text-sm font-medium text-sev-major-ink">
                        <Icon name="warning" className="h-4 w-4 shrink-0" /> {t("round.seeFirst")}
                      </p>
                    )}
                    {at && (
                      <p className="flex items-center gap-1 text-sm text-primary">
                        <Icon name="check" className="h-4 w-4" />
                        {t("round.givenAt", { time: new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) })}
                      </p>
                    )}
                  </div>
                  <button type="button" onClick={() => setGiven(p.id, m.id, time, !at)}
                          aria-label={`${t(at ? "round.undo" : "round.give")}: ${m.text}, ${t("round.patient", { number: p.number })}`}
                          className={`min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold ${at ? "border border-border-strong" : "bg-primary text-white"}`}>
                    {t(at ? "round.undo" : "round.give")}
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        <details open={setting} onToggle={(e) => setSetting(e.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary underline">{t("round.setTimes")}</summary>
          <p className="mb-2 text-sm text-muted">{t("round.setTimesHelp")}</p>
          <ul className="space-y-3">
            {p.meds.map((m) => (
              <li key={m.id}>
                <p className="text-sm font-medium">{m.text}</p>
                <div role="group" aria-label={t("round.timesFor", { name: m.text })} className="mt-1 grid grid-cols-4 gap-1">
                  {TIMES.map((x) => {
                    const on = Boolean(p.times[m.id]?.includes(x));
                    return (
                      <button key={x} type="button" aria-pressed={on} onClick={() => toggleTime(p.id, m.id, x)}
                              className={`min-h-11 rounded-lg border px-1 text-xs ${on ? "border-primary bg-primary/10 font-semibold text-primary" : "border-border-strong"}`}>
                        {on && <span aria-hidden="true">✓ </span>}{t(`round.time.${x}`)}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ul>
        </details>

        <div className="flex flex-wrap gap-x-4">
          <button type="button" onClick={() => onOpen("/results")} className="min-h-11 text-sm font-semibold text-primary underline">{t("round.seeWarnings")}</button>
          <button type="button" onClick={() => onOpen("/check")} className="min-h-11 text-sm font-medium text-primary underline">{t("round.edit")}</button>
          <button type="button" onBlur={() => setRemoving(false)} onClick={() => (removing ? removePatient(p.id) : setRemoving(true))}
                  className="min-h-11 text-sm text-muted underline">
            {t(removing ? "round.removeSure" : "round.remove")}
          </button>
        </div>
      </section>
    </li>
  );
}

/** What the next shift needs: given, and still to give, for this round. Built from the marks. */
function Handover({ patients, time }: { patients: RoundPatient[]; time: Time }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState("");
  const [ending, setEnding] = useState(false);
  const lines = patients.flatMap((p) => {
    const due = dueNow(p, time);
    const names = (given: boolean) => due.filter((m) => Boolean(givenAt(p, m.id, time)) === given).map((m) => m.text).join(", ") || "–";
    return [`${t("round.patient", { number: p.number })}`, `  ${t("round.handoverGiven", { names: names(true) })}`, `  ${t("round.handoverLeft", { names: names(false) })}`];
  });
  const text = [t("round.handoverHead", { time: t(`round.time.${time}`), date: new Date().toLocaleString() }), ...lines, "", t("round.handoverFoot")].join("\n");
  return (
    <section aria-labelledby="handover-h" className="space-y-2 rounded-xl border border-sand bg-surface p-4">
      <h3 id="handover-h" className="font-semibold">{t("round.handover")}</h3>
      <pre className="rounded-lg bg-cream p-3 font-sans text-sm break-words whitespace-pre-wrap">{text}</pre>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white"
                onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(text), () => setCopied(""))}>
          {t(copied === text ? "message.copied" : "round.copy")}
        </button>
        <button type="button" onBlur={() => setEnding(false)} onClick={() => (ending ? clearRound() : setEnding(true))}
                className="min-h-11 rounded-lg border border-border-strong px-4 text-sm">
          {t(ending ? "round.endSure" : "round.end")}
        </button>
      </div>
    </section>
  );
}
