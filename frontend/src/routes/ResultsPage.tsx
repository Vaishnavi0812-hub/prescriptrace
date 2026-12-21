import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { AddToRound } from "../components/AddToRound";
import { CaseSheet } from "../components/CaseSheet";
import { InteractionMap } from "../components/charts/InteractionMap";
import { SeverityOverview } from "../components/charts/SeverityOverview";
import { FindingCard, type Detail } from "../components/FindingCard";
import { GivingChecklist } from "../components/GivingChecklist";
import { MessagePanel } from "../components/MessagePanel";
import { RecallSection } from "../components/RecallSection";
import { FinishReview } from "../components/ReviewControls";
import { SharePanel } from "../components/SharePanel";
import { Icon } from "../components/Severity";
import { Skeleton } from "../components/Skeleton";
import { ApiError, type CheckResponse, type Finding, type PatientSummary } from "../lib/api";
import { linkOf } from "../lib/existing";
import { useMedications, type Med } from "../lib/medications";
import { missingFields } from "../lib/patient";
import { useOfflineInfo } from "../lib/offline/store";
import { checkKey } from "../lib/review";
import { useRole } from "../lib/role";
import { findSame, saveCheck, useSavedChecks } from "../lib/saved";
import { checkItems, useCheck } from "../lib/useCheck";

const DETAIL_KEY = "prescriptrace.detail"; // a per-device display preference, not patient data

function useDetail(): [Detail, (d: Detail) => void] {
  const [detail, setDetail] = useState<Detail>(() => {
    try {
      return localStorage.getItem(DETAIL_KEY) === "professional" ? "professional" : "simple";
    } catch {
      return "simple";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(DETAIL_KEY, detail);
    } catch {
      // ignore: preference simply isn't remembered
    }
  }, [detail]);
  return [detail, setDetail];
}

/** A result computed on this phone: say plainly what was not checked. */
function OfflineBanner({ offline }: { offline: NonNullable<CheckResponse["offline"]> }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-2 rounded-xl border-2 border-sev-moderate bg-sev-moderate/15 p-4" aria-labelledby="offline-result-h">
      <h2 id="offline-result-h" className="flex items-center gap-2 text-lg font-bold">
        <Icon name="alert" className="h-5 w-5 text-sev-moderate-ink" />
        {t("offline.resultTitle")}
      </h2>
      <p>{t("offline.resultBody", { date: new Date(offline.generated_at).toLocaleDateString() })}</p>
      {offline.context_ignored && <p className="font-semibold">{t("offline.contextIgnored")}</p>}
      <p className="text-sm font-medium">{t("offline.notChecked")}</p>
      <ul className="list-disc pl-5 text-sm">
        {(["recalls", "notes", "context", "minor"] as const).filter((k) => k !== "context" || !offline.context_checked).map((k) => (
          <li key={k}>{t(`offline.notCheckedItems.${k}`)}</li>
        ))}
      </ul>
      <p className="text-sm">{t("offline.recheck")}</p>
    </section>
  );
}

/** Opt-in: keep this check on this device (Saved page). */
function SaveButton({ data }: { data: CheckResponse }) {
  const { t } = useTranslation();
  const { meds, context } = useMedications();
  useSavedChecks(); // re-render when saves change
  const existing = findSame(meds, context);
  const [justSaved, setJustSaved] = useState(false);
  if (existing || justSaved) {
    return (
      <Link to="/saved" className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-primary underline">
        <Icon name="check" /> {t("saved.savedHere")}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={() => {
        saveCheck(meds, context, data);
        setJustSaved(true);
      }}
      title={t("saved.saveHint")}
      className="min-h-11 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium"
    >
      {t("saved.save")}
    </button>
  );
}

/** "What if this medicine were not in the list?" Exploration for a conversation with the
 *  prescriber, worded so it never reads as advice to stop anything. */
function ComparePanel({
  meds,
  excluded,
  onChange,
  now,
  before,
}: {
  meds: { id: string; text: string }[];
  excluded: string[];
  onChange: (ids: string[]) => void;
  now: CheckResponse["summary"];
  before?: CheckResponse["summary"];
}) {
  const { t } = useTranslation();
  const toggle = (id: string) =>
    onChange(excluded.includes(id) ? excluded.filter((x) => x !== id) : [...excluded, id]);
  return (
    <details className="rounded-xl border border-sand bg-surface" open={excluded.length > 0}>
      <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold">{t("compare.title")}</summary>
      <div className="space-y-3 border-t border-sand p-4">
        <p className="text-sm text-muted">{t("compare.help")}</p>
        <ul className="flex flex-wrap gap-2">
          {meds.map((m) => {
            const off = excluded.includes(m.id);
            const last = !off && meds.length - excluded.length <= 1;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  aria-pressed={off}
                  disabled={last}
                  onClick={() => toggle(m.id)}
                  className={`min-h-11 rounded-full border px-3 text-sm disabled:opacity-50 ${
                    off ? "border-primary bg-primary text-white line-through" : "border-border-strong"
                  }`}
                >
                  {off ? t("compare.hidden", { name: m.text }) : m.text}
                </button>
              </li>
            );
          })}
        </ul>
        {excluded.length > 0 && (
          <div className="space-y-2 rounded-lg bg-sev-moderate/15 p-3 text-sm" role="status">
            <p className="font-semibold">
              {t("compare.showing", { names: meds.filter((m) => excluded.includes(m.id)).map((m) => m.text).join(", ") })}
            </p>
            {before && (
              <p>
                {t("compare.numbers", {
                  attentionNow: now.needs_attention,
                  attentionBefore: before.needs_attention,
                  worthNow: now.worth_checking,
                  worthBefore: before.worth_checking,
                })}
              </p>
            )}
            <p>{t("compare.notAdvice")}</p>
            <button type="button" onClick={() => onChange([])} className="min-h-11 font-medium text-primary underline">
              {t("compare.reset")}
            </button>
          </div>
        )}
      </div>
    </details>
  );
}

/** What this check covered for the patient, and any "just in case" assumption it made. */
function PatientSummaryCard({ patient }: { patient: PatientSummary }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="patient-summary" className="rounded-xl border border-sand bg-surface p-4 text-sm">
      <h2 id="patient-summary" className="mb-1 font-semibold">
        {t("patient.summaryTitle")}
      </h2>
      {patient.checked_for.length > 0 ? (
        <p>{t("patient.checkedFor", { list: patient.checked_for.join("; ") })}</p>
      ) : (
        <p className="text-muted">{t("patient.checkedNothing")}</p>
      )}
      {patient.egfr_note && <p className="mt-1">{patient.egfr_note}</p>}
      {patient.assumptions.map((a) => (
        <p key={a} className="mt-1 font-medium text-sev-major-ink">
          {a}
        </p>
      ))}
      <p className="mt-2 text-muted">{t("patient.summaryNote")}</p>
    </section>
  );
}

/** How many warnings one prescription alone would not show (new medicine + one already taken). */
function ExistingNote({ findings, meds }: { findings: Finding[]; meds: Med[] }) {
  const { t } = useTranslation();
  if (!meds.some((m) => m.existing)) {
    return meds.length > 1 ? <p className="text-sm text-muted print:hidden">{t("existing.hint")}</p> : null;
  }
  const count = findings.filter((f) => linkOf(f, meds) === "new-with-existing").length;
  return (
    <p className="flex items-start gap-2 rounded-xl border border-primary bg-primary/5 p-3 text-sm font-medium">
      <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
      {count > 0 ? t("existing.count", { count }) : t("existing.none")}
    </p>
  );
}

const isDuplicate = (f: Finding) => f.type === "duplicate_ingredient" || f.type === "duplicate_class";

export default function ResultsPage() {
  const { t } = useTranslation();
  const { meds, context, ready } = useMedications();
  const [detail, setDetail] = useDetail();
  const role = useRole();
  const offlineInfo = useOfflineInfo();

  const [excluded, setExcluded] = useState<string[]>([]); // "compare without" (exploration only)
  const allItems = checkItems(meds);
  const items = allItems.filter((i) => !excluded.includes(i.id));
  const comparing = excluded.length > 0;
  const { data, error, isPending, refetch, isFetching } = useCheck(items, context, ready);
  // The full list's result (already cached) for the before/after numbers while comparing.
  const { data: full } = useCheck(allItems, context, ready && comparing);

  const missing = missingFields(context, true);
  if (!ready || missing.length > 0) {
    return (
      <section className="space-y-4 py-6 text-center">
        <p>{ready ? t("patient.missing", { fields: missing.map((f) => t(`patient.field.${f}`)).join(", ") }) : t("results.notReady")}</p>
        <Link to="/check" className="inline-flex min-h-11 items-center font-semibold text-primary underline">
          {t("results.back")}
        </Link>
      </section>
    );
  }

  if (isPending) {
    return (
      <section className="space-y-4 py-4" aria-busy="true" aria-live="polite">
        <p className="sr-only">{t("results.loading")}</p>
        <div className="h-10 w-2/3 animate-pulse rounded bg-sand" />
        <Skeleton lines={4} />
        <Skeleton lines={3} />
        <Skeleton lines={2} />
      </section>
    );
  }

  if (error || !data) {
    const offline = !(error instanceof ApiError);
    return (
      <section className="space-y-4 py-6" role="alert">
        <h1 className="text-xl font-bold">{offline ? t("results.offlineTitle") : t("results.errorTitle")}</h1>
        <p>{offline ? t("results.offlineBody") : (error as ApiError).message}</p>
        {offline && !offlineInfo && (
          <p className="text-sm">
            {t("offline.setUpHint")}{" "}
            <Link to="/about" className="inline-flex min-h-11 items-center font-medium text-primary underline">
              {t("offline.setUpLink")}
            </Link>
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => void refetch()}
            disabled={isFetching}
            className="min-h-12 rounded-xl bg-primary px-5 font-semibold text-white disabled:opacity-60"
          >
            {t("common.retry")}
          </button>
          <Link to="/check" className="inline-flex min-h-12 items-center px-2 font-semibold text-primary underline">
            {t("results.back")}
          </Link>
        </div>
      </section>
    );
  }

  const nonDup = data.findings.filter((f) => !isDuplicate(f));
  const attention = nonDup.filter((f) => f.severity === "contraindicated" || f.severity === "major");
  const worth = nonDup.filter((f) => f.severity === "moderate");
  const other = nonDup.filter((f) => f.severity === "minor" || f.severity === "unknown");
  const duplicates = data.findings.filter(isDuplicate);
  const s = data.summary;
  const nothingFound = data.findings.length === 0 && data.recalls.flags.length === 0;
  const review = checkKey(data.findings);
  const card = (f: Finding) => (
    <FindingCard key={f.id} finding={f} detail={detail} link={linkOf(f, meds)} review={comparing ? undefined : review} />
  );
  const gaps = data.no_interaction_data ?? [];

  return (
    <article className="space-y-6 py-4" aria-live="polite">
      {/* (1) one plain-language headline */}
      <header className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold">
          {s.needs_attention > 0 ? (
            <Icon name="warning" className="h-7 w-7 text-sev-major-ink" />
          ) : (
            <Icon name="check" className="h-7 w-7 text-primary" />
          )}
          {s.headline}
        </h1>
        <p className="text-sm text-muted">
          {t("results.checked", { count: s.checked_medicines })}
          {s.worth_checking > 0 && <> · {t("results.worthCount", { count: s.worth_checking })}</>}
        </p>
        {/* On paper: when, and which medicines (names only; nothing about the patient). */}
        <div className="hidden text-sm print:block">
          <p>{t("print.printed", { date: new Date().toLocaleString() })}</p>
          <p className="font-semibold">{t("print.medicines")}</p>
          <ul className="list-disc pl-5">
            {data.medicines.map((m) => (
              <li key={m.id}>
                {m.text} ({m.ingredients.map((i) => i.name).join(", ")})
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden" role="group" aria-label={t("results.detailLabel")}>
          {(["simple", "professional"] as const).map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={detail === d}
              onClick={() => setDetail(d)}
              className={`min-h-11 rounded-lg border px-3 text-sm font-medium ${
                detail === d ? "border-primary bg-primary text-white" : "border-border-strong bg-surface"
              }`}
            >
              {t(`results.detail.${d}`)}
            </button>
          ))}
          <button
            type="button"
            onClick={() => window.print()}
            className="ml-auto min-h-11 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium"
          >
            {t("print.button")}
          </button>
          {!comparing && <SaveButton data={data} />}
          {!comparing && !data.offline && <SharePanel />}
        </div>
      </header>

      {data.offline && <OfflineBanner offline={data.offline} />}
      {!comparing && <ExistingNote findings={data.findings} meds={meds} />}
      {data.patient && <PatientSummaryCard patient={data.patient} />}
      {role === "student" && !comparing && <CaseSheet data={data} />}

      <div className={`space-y-6 transition-opacity print:hidden ${isFetching ? "opacity-60" : ""}`} aria-busy={isFetching}>
        {allItems.length > 1 && (
          <ComparePanel
            meds={allItems.map((i) => ({ id: i.id, text: i.text }))}
            excluded={excluded}
            onChange={setExcluded}
            now={data.summary}
            before={comparing ? full?.summary : undefined}
          />
        )}
        <SeverityOverview findings={data.findings} />
        <InteractionMap data={data} />
      </div>

      {/* (2) highest-severity items first */}
      {attention.length > 0 && (
        <section aria-labelledby="attention-h" className="space-y-3">
          <h2 id="attention-h" className="text-xl font-bold">{t("results.attention")}</h2>
          <ul className="space-y-3">
            {attention.map(card)}
          </ul>
        </section>
      )}

      {/* (3) recall and alert flags + checklist */}
      <RecallSection recalls={data.recalls} notChecked={Boolean(data.offline)} />

      {/* (4) duplicate therapy */}
      {duplicates.length > 0 && (
        <section aria-labelledby="dup-h" className="space-y-3">
          <h2 id="dup-h" className="text-xl font-bold">{t("results.duplicates")}</h2>
          <ul className="space-y-3">
            {duplicates.map(card)}
          </ul>
        </section>
      )}

      {worth.length > 0 && (
        <section aria-labelledby="worth-h" className="space-y-3">
          <h2 id="worth-h" className="text-xl font-bold">{t("results.worth")}</h2>
          <ul className="space-y-3">
            {worth.map(card)}
          </ul>
        </section>
      )}

      {data.notes.length > 0 && (
        <section aria-labelledby="notes-h" className="space-y-3">
          <h2 id="notes-h" className="text-xl font-bold">{t("results.notes")}</h2>
          <p className="text-sm text-muted">{t("results.notesHelp")}</p>
          <ul className="space-y-3">
            {data.notes.map((n, i) => (
              <li key={`${n.medicine}-${n.context}-${i}`}>
                {/* Collapsed: label quotes are long; one line each until tapped. */}
                <details className="rounded-xl border border-sand bg-surface">
                  <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold">
                    {n.medicine} · {t(`contextName.${n.context}`)}
                  </summary>
                  <div className="border-t border-sand px-4 py-3">
                    <blockquote className="border-l-2 border-sand pl-2 text-sm">{n.text}</blockquote>
                    {n.evidence.url && (
                      <a href={n.evidence.url} target="_blank" rel="noreferrer noopener"
                         className="inline-flex min-h-11 items-center text-sm text-primary underline">
                        {t("results.readLabel")}
                      </a>
                    )}
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      {other.length > 0 && (
        <details className="rounded-xl border border-sand bg-surface">
          <summary className="flex min-h-12 cursor-pointer items-center px-4 font-medium">
            {t("results.other", { count: other.length })}
          </summary>
          <ul className="space-y-3 border-t border-sand p-3">
            {other.map(card)}
          </ul>
        </details>
      )}

      {/* What to do with the warnings: ask the prescriber, record the review (ADR-027). */}
      {!comparing && data.findings.length > 0 && (
        <>
          <MessagePanel key={review} data={data} review={review} />
          <FinishReview findings={data.findings} review={review} />
        </>
      )}
      {role === "nurse" && !comparing && <AddToRound />}
      {role === "nurse" && <GivingChecklist />}

      {/* (5) "no known issues" — carefully worded */}
      {(nothingFound || data.no_known_issue_pairs.length > 0 || gaps.length > 0) && (
        <section className="rounded-xl border border-sand bg-surface p-4">
          {nothingFound && (
            <p className="flex items-center gap-2 font-semibold text-primary">
              <Icon name="check" className="h-5 w-5" />
              {t("results.noKnown")}
            </p>
          )}
          {gaps.length > 0 && (
            <p className="my-2 rounded-lg border border-accent bg-accent/10 p-3 text-sm">
              <strong>{t("results.noDataTitle", { names: gaps.map((g) => g.name).join(", ") })}</strong>{" "}
              {t("results.noDataBody", { count: gaps.length })}
            </p>
          )}
          {data.no_known_issue_pairs.length > 0 && (
            <details>
              <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
                {t("results.quietPairs", { count: data.no_known_issue_pairs.length })}
              </summary>
              <ul className="list-disc pl-5 text-sm">
                {data.no_known_issue_pairs.map(([a, b]) => <li key={`${a}|${b}`}>{a} + {b}</li>)}
              </ul>
            </details>
          )}
          <p className="mt-2 text-sm text-muted">{data.absence_note}</p>
        </section>
      )}

      {/* (6) sources */}
      <details className="rounded-xl border border-sand bg-surface">
        <summary className="flex min-h-12 cursor-pointer items-center px-4 font-medium">
          {t("results.sources")}
        </summary>
        <ul className="space-y-1 border-t border-sand p-4 text-sm">
          {data.data_versions.map((d) => (
            <li key={d.code}>
              <span className="font-medium">{d.name}</span>
              {d.version && <span className="text-muted"> · {d.version}</span>}
              <span className="text-muted"> · {d.licence}</span>
            </li>
          ))}
        </ul>
      </details>

      <p className="text-sm text-muted">{data.disclaimer}</p>
      <Link to="/check" className="inline-flex min-h-12 items-center font-semibold text-primary underline print:hidden">
        {t("results.edit")}
      </Link>
    </article>
  );
}
