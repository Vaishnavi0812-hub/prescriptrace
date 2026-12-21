import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { Icon, SeverityBadge, type Level } from "../components/Severity";
import { Skeleton } from "../components/Skeleton";
import {
  fetchRecent,
  matchAlert,
  notificationsOn,
  notificationsSupported,
  requestCheckNow,
  setNotifications,
  useLive,
  watchlist,
  type LiveAlert,
  type Match,
} from "../lib/live";
import { useMedications } from "../lib/medications";
import { useSavedChecks } from "../lib/saved";
import { Segmented } from "./InsightsPage";

export function alertLevel(a: Pick<LiveAlert, "region" | "classification">): Level {
  if (a.classification === "Spurious" || a.classification === "Class I") return "serious";
  if (a.classification === "Class III") return "info";
  return "warning";
}

/** Live alert watch: official alerts as they are published, matched on this device. */
export default function LivePage() {
  const { t, i18n } = useTranslation();
  const live = useLive();
  const { meds } = useMedications();
  const saved = useSavedChecks();
  const [region, setRegion] = useState<"" | "IN" | "US">("IN"); // India first
  const [shown, setShown] = useState(15);
  const [notify, setNotify] = useState(notificationsOn());
  const recent = useQuery({
    queryKey: ["live-recent", region],
    queryFn: ({ signal }) => fetchRecent(region || null, signal),
    staleTime: 60_000,
  });
  const checkNow = useMutation({ mutationFn: requestCheckNow });

  const watched = useMemo(() => watchlist(meds, saved), [meds, saved]);
  const alerts = useMemo(() => {
    const seen = new Set<number>();
    return [...live.incoming.filter((a) => !region || a.region === region), ...(recent.data?.alerts ?? [])].filter((a) =>
      seen.has(a.id) ? false : (seen.add(a.id), true),
    );
  }, [live.incoming, recent.data, region]);
  const matched = alerts
    .map((a) => ({ alert: a, matches: matchAlert(a, watched) }))
    .filter((x) => x.matches.length > 0)
    .sort((x, y) => Number(y.matches.some((m) => m.how === "brand")) - Number(x.matches.some((m) => m.how === "brand")));
  const status = live.status ?? recent.data?.status ?? null;
  const ago = (iso: string | null) => (iso ? relative(iso, i18n.language) : t("live.never"));

  return (
    <section className="space-y-5 py-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("live.title")}</h1>
        <p className="text-sm text-muted">{t("live.intro")}</p>
      </header>

      {/* Connection and source status */}
      <div className="space-y-3 rounded-xl border border-sand bg-surface p-4">
        <p className="flex items-center gap-2 font-semibold" role="status" aria-live="polite">
          <span className={`relative inline-flex h-3 w-3 rounded-full ${live.connection === "live" ? "bg-primary" : live.connection === "connecting" ? "bg-sev-moderate" : "bg-sev-contraindicated"}`} aria-hidden="true">
            {live.connection === "live" && <span className="absolute inset-0 animate-ping rounded-full bg-primary opacity-60 motion-reduce:hidden" />}
          </span>
          {t(`live.connection.${live.connection}`)}
        </p>
        {status && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
            <dt className="text-muted">{t("live.source")}</dt>
            <dd>{status.source}</dd>
            <dt className="text-muted">{t("live.lastCheck")}</dt>
            <dd>
              {status.checking ? t("live.checkingNow") : ago(status.last_check_at)}
              {status.last_new !== null && !status.checking && <> · {t("live.foundNew", { count: status.last_new })}</>}
            </dd>
            {status.interval_hours > 0 && (
              <>
                <dt className="text-muted">{t("live.schedule")}</dt>
                <dd>{t("live.every", { count: status.interval_hours })}</dd>
              </>
            )}
          </dl>
        )}
        {status?.last_error && <p className="text-sm text-sev-major-ink" role="alert">{t("live.sourceError")}</p>}
        <button
          type="button"
          onClick={() => checkNow.mutate()}
          disabled={checkNow.isPending || Boolean(status?.checking)}
          className="min-h-11 rounded-lg border border-primary px-4 font-medium text-primary disabled:opacity-60"
        >
          {status?.checking ? t("live.checkingNow") : t("live.checkNow")}
        </button>
        {checkNow.data && !checkNow.data.started && (
          <p className="text-sm text-muted">{checkNow.data.reason === "rate" ? t("live.rateLimited") : t("live.alreadyRunning")}</p>
        )}
        <p className="text-xs text-muted">{t("live.usNote")}</p>
      </div>

      {/* The user's medicines, matched on this device */}
      <div className="space-y-3 rounded-xl border border-sand bg-surface p-4">
        <h2 className="font-semibold">{t("live.watchTitle")}</h2>
        <p className="flex items-start gap-2 text-sm text-muted">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          {t("live.privacy")}
        </p>
        {watched.length === 0 ? (
          <p className="text-sm">
            {t("live.watchEmpty")}{" "}
            <Link to="/check" className="inline-flex min-h-11 items-center font-medium text-primary underline">{t("saved.start")}</Link>
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {watched.map((w) => (
              <li key={w.key} className="rounded-full bg-cream px-3 py-1 text-sm">{w.label}</li>
            ))}
          </ul>
        )}
        {notificationsSupported() && watched.length > 0 && (
          <button
            type="button"
            aria-pressed={notify}
            onClick={async () => setNotify(await setNotifications(!notify))}
            className={`min-h-11 rounded-lg border px-4 text-sm font-medium ${notify ? "border-primary bg-primary text-white" : "border-border-strong"}`}
          >
            {notify ? t("live.notifyOn") : t("live.notifyOff")}
          </button>
        )}
      </div>

      {matched.length > 0 && (
        <section aria-labelledby="matches-h" className="space-y-3">
          <h2 id="matches-h" className="text-xl font-bold">{t("live.matchesTitle", { count: matched.length })}</h2>
          <ul className="space-y-3">
            {matched.map(({ alert, matches }) => (
              <AlertCard key={alert.id} alert={alert} matches={matches} />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="feed-h" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="feed-h" className="text-xl font-bold">{t("live.feedTitle")}</h2>
          <Segmented
            label={t("insights.region")}
            value={region}
            options={[{ value: "", label: t("live.all") }, { value: "IN", label: t("insights.india") }, { value: "US", label: t("insights.usa") }]}
            onChange={(v) => setRegion(v as "" | "IN" | "US")}
          />
        </div>
        {recent.isPending && <Skeleton lines={5} />}
        {recent.isError && <p role="alert" className="rounded-xl border border-sand bg-surface p-4">{t("insights.offline")}</p>}
        <ul className="space-y-3" aria-live="polite">
          {alerts.slice(0, shown).map((a) => (
            <AlertCard key={a.id} alert={a} matches={matchAlert(a, watched)} />
          ))}
        </ul>
        {alerts.length > shown && (
          <button type="button" onClick={() => setShown((n) => n + 15)} className="min-h-11 font-medium text-primary underline">
            {t("live.showMore")}
          </button>
        )}
        <p className="text-xs text-muted">{t("live.feedNote")}</p>
      </section>
    </section>
  );
}

function AlertCard({ alert, matches }: { alert: LiveAlert; matches: Match[] }) {
  const { t } = useTranslation();
  return (
    <li className="animate-[slidein_.4s_ease-out] rounded-xl border border-sand bg-surface p-4 motion-reduce:animate-none">
      <div className="flex flex-wrap items-center gap-2">
        <SeverityBadge level={alertLevel(alert)} />
        {alert.is_new && (
          <span className="inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-white">
            <Icon name="info" className="h-3 w-3" /> {t("live.new")}
          </span>
        )}
        <span className="text-sm text-muted">
          {t(`region.${alert.region}`, alert.region)} · {alert.classification ? t(`insights.class.${alert.classification}`, alert.classification) : ""}
          {alert.report_date && ` · ${alert.report_date.slice(0, 7)}`}
        </span>
      </div>
      <p className="mt-2 line-clamp-3 font-semibold">{alert.product_description}</p>
      {alert.lot_info && <p className="text-sm">{alert.lot_info}</p>}
      {matches.length > 0 && (
        <ul className="mt-2 space-y-1 rounded-lg bg-sev-moderate/15 p-2 text-sm">
          {matches.map((m) => (
            <li key={m.watched.key} className="flex items-start gap-1.5">
              <Icon name="alert" className="mt-0.5 h-4 w-4 shrink-0 text-sev-moderate-ink" />
              {m.how === "brand" ? t("live.matchBrand", { name: m.watched.label }) : t("live.matchIngredient", { name: m.watched.label })}
            </li>
          ))}
          <li className="text-xs">{t("live.matchConsider")}</li>
        </ul>
      )}
      <details className="mt-2">
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-primary underline">{t("live.details")}</summary>
        <div className="space-y-1 text-sm">
          <p>{alert.product_description}</p>
          {alert.reason && <p><span className="text-muted">{t("recalls.reason")}: </span>{alert.reason}</p>}
          {alert.firm && <p><span className="text-muted">{t("recalls.firm")}: </span>{alert.firm}</p>}
          <p className="text-muted">{alert.dataset_name} · {t("results.record")}: {alert.record_id}</p>
          <div className="flex flex-wrap gap-x-4">
            {alert.url && <a href={alert.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-primary underline">{t("results.openSource")}</a>}
            {alert.ingredients.map((i) => (
              <Link key={i.rxcui} to={`/medicine/${i.rxcui}`} className="inline-flex min-h-11 items-center capitalize text-primary underline">{i.name}</Link>
            ))}
          </div>
        </div>
      </details>
    </li>
  );
}

function relative(iso: string, lang: string): string {
  const minutes = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
  if (Math.abs(minutes) < 60 * 48) return rtf.format(Math.round(minutes / 60), "hour");
  return rtf.format(Math.round(minutes / 1440), "day");
}
