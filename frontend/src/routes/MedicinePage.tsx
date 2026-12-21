import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useParams } from "react-router-dom";

import { BarList, StatTile } from "../components/charts/BarList";
import { ColumnChart } from "../components/charts/ColumnChart";
import { SEVERITY_FILL, SEVERITY_ICON } from "../components/charts/SeverityOverview";
import { DrugSearch } from "../components/DrugSearch";
import { Icon, SeverityBadge } from "../components/Severity";
import { Skeleton } from "../components/Skeleton";
import { ApiError, fetchProfile, type SearchHit, type Severity } from "../lib/api";
import { useMedications } from "../lib/medications";

const LEVELS: Severity[] = ["contraindicated", "major", "moderate", "minor", "unknown"];

/** Look up one medicine: what it is, what it is known to interact with, and its alert history. */
export default function MedicinePage() {
  const { t } = useTranslation();
  const { rxcui } = useParams();
  const navigate = useNavigate();
  const [choices, setChoices] = useState<SearchHit | null>(null);

  const open = (hit: SearchHit) => {
    if (hit.ingredients.length === 1) navigate(`/medicine/${hit.ingredients[0]}`);
    else setChoices(hit); // a combination: pick which ingredient to look at
  };

  return (
    <section className="space-y-5 py-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("medicine.title")}</h1>
        <p className="text-sm text-muted">{t("medicine.intro")}</p>
      </header>
      <DrugSearch onPick={open} onType={() => undefined} typedHint={false} label={t("medicine.search")} />
      {choices && (
        <div className="space-y-2 rounded-xl border border-sand bg-surface p-3">
          <p className="font-medium">{t("medicine.pickIngredient", { name: choices.label })}</p>
          <div className="flex flex-wrap gap-2">
            {choices.ingredients.map((rx, i) => (
              <button key={rx} type="button" onClick={() => { setChoices(null); navigate(`/medicine/${rx}`); }}
                      className="min-h-11 rounded-lg border border-border-strong px-3 capitalize">
                {choices.ingredient_names[i] ?? rx}
              </button>
            ))}
          </div>
        </div>
      )}
      {rxcui ? <Profile rxcui={rxcui} /> : <p className="text-sm text-muted">{t("medicine.empty")}</p>}
    </section>
  );
}

function Profile({ rxcui }: { rxcui: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { addPicked, meds } = useMedications();
  const [level, setLevel] = useState<Severity | null>(null);
  const [filter, setFilter] = useState("");
  const [showAll, setShowAll] = useState(false);
  const { data: p, error, isPending } = useQuery({
    queryKey: ["profile", rxcui],
    queryFn: ({ signal }) => fetchProfile(rxcui, signal),
    staleTime: 10 * 60_000,
  });

  const partners = useMemo(() => {
    if (!p) return [];
    const all = [...p.serious_partners, ...p.moderate_partners];
    const q = filter.trim().toLowerCase();
    return all.filter((x) => (!level || x.severity === level) && (!q || x.name.toLowerCase().includes(q)));
  }, [p, level, filter]);

  if (isPending) return <Skeleton lines={6} />;
  if (error || !p) {
    return <p role="alert" className="rounded-xl border border-sand bg-surface p-4">{error instanceof ApiError ? error.message : t("insights.offline")}</p>;
  }

  const asHit = (rx: string, name: string): SearchHit => ({ label: name, kind: "ingredient", ingredients: [rx],
                                                         ingredient_names: [name], ref: `ingredient:${rx}`, source: "profile" });
  const inList = (rx: string) => meds.some((m) => m.picked?.ingredients.includes(rx));
  const addAndGo = (...hits: SearchHit[]) => {
    hits.filter((h) => !inList(h.ingredients[0]!)).forEach((h) => addPicked(h));
    navigate("/check");
  };

  const counts = LEVELS.map((s) => ({ s, n: p.interaction_counts[s] ?? 0 })).filter((x) => x.n > 0);
  const totalKnown = counts.reduce((a, b) => a + b.n, 0);
  const listable = new Set<Severity>(["contraindicated", "major", "moderate"]);
  const shown = showAll ? partners : partners.slice(0, 12);
  const years = (region: string) => {
    const byYear = p.alerts_by_year[region] ?? {};
    const ys = Object.keys(byYear).map(Number);
    if (ys.length === 0) return [];
    const out = [];
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) out.push({ key: String(y), short: `'${String(y).slice(2)}`, long: String(y), values: { n: byYear[String(y)] ?? 0 } });
    return out;
  };

  return (
    <article className="space-y-5" aria-labelledby="profile-h">
      <header className="space-y-2 rounded-xl border border-sand bg-surface p-4">
        <h2 id="profile-h" className="text-2xl font-bold capitalize">{p.name}</h2>
        {p.other_names.length > 0 && <p className="text-sm text-muted">{t("medicine.alsoCalled", { names: p.other_names.join(", ") })}</p>}
        {p.india_brands.length > 0 && <p className="text-sm">{t("medicine.indiaBrands", { names: p.india_brands.join(", ") })}</p>}
        {p.us_brands.length > 0 && <p className="text-sm text-muted">{t("medicine.usBrands", { names: p.us_brands.join(", "), count: p.us_brand_total })}</p>}
        <button type="button" onClick={() => addAndGo(asHit(p.rxcui, p.name))} disabled={inList(p.rxcui)}
                className="min-h-11 rounded-xl bg-primary px-4 font-semibold text-white hover:bg-primary-hover disabled:opacity-60">
          {inList(p.rxcui) ? t("medicine.inList") : t("medicine.addToList")}
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3">
        <StatTile label={t("medicine.knownInteractions")} value={totalKnown.toLocaleString()} note={t("medicine.knownNote")} />
        <StatTile label={t("medicine.seriousInteractions")} value={((p.interaction_counts.contraindicated ?? 0) + (p.interaction_counts.major ?? 0)).toLocaleString()} note={t("medicine.seriousNote")} />
      </div>

      {(p.classes.length > 0 || p.rule_groups.length > 0 || p.context_contraindications.length > 0) && (
        <section className="space-y-2 rounded-xl border border-sand bg-surface p-4" aria-labelledby="about-med-h">
          <h3 id="about-med-h" className="font-semibold">{t("medicine.whatItIs")}</h3>
          {p.classes.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {p.classes.map((c) => (
                <li key={`${c.source}-${c.name}`} className="rounded-full bg-cream px-3 py-1 text-sm">{c.name}</li>
              ))}
            </ul>
          )}
          {p.rule_groups.length > 0 && <p className="text-sm">{t("medicine.ruleGroups", { groups: p.rule_groups.join(", ") })}</p>}
          {p.context_contraindications.length > 0 && (
            <p className="flex items-start gap-2 text-sm">
              <span className="text-sev-contraindicated"><Icon name="stop" /></span>
              {t("medicine.contexts", { list: p.context_contraindications.map((c) => t(`contextName.${c}`, c)).join(", ") })}
            </p>
          )}
        </section>
      )}

      <section className="space-y-3 rounded-xl border border-sand bg-surface p-4" aria-labelledby="partners-h">
        <h3 id="partners-h" className="font-semibold">{t("medicine.bySeverity")}</h3>
        {counts.length === 0 ? (
          <p className="text-sm">{p.absence_note}</p>
        ) : (
          <>
            <p id="level-help" className="text-sm text-muted">{t("medicine.tapToFilter")}</p>
            <BarList
              items={counts.map(({ s, n }) => ({
                key: s,
                label: (
                  <span className="inline-flex items-center gap-1.5">
                    <Icon name={SEVERITY_ICON[s]} /> {t(`severity.${s}`)}
                    {!listable.has(s) && <span className="text-xs text-muted">({t("medicine.notListed")})</span>}
                  </span>
                ),
                value: n,
                color: SEVERITY_FILL[s],
              }))}
              onSelect={(k) => setLevel((cur) => (cur === k || !listable.has(k as Severity) ? null : (k as Severity)))}
              selected={level}
              describedBy="level-help"
            />
          </>
        )}

        {(p.serious_partners.length > 0 || p.moderate_partners.length > 0) && (
          <div className="space-y-2">
            <label className="block text-sm font-medium" htmlFor="partner-filter">{t("medicine.filterLabel")}</label>
            <input id="partner-filter" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={t("medicine.filterPlaceholder")}
                   className="min-h-11 w-full rounded-lg border border-border-strong px-3" />
            <p className="text-sm text-muted" aria-live="polite">
              {t("medicine.showing", { count: partners.length })}
              {level && (
                <button type="button" onClick={() => setLevel(null)} className="ml-2 min-h-11 font-medium text-primary underline">
                  {t("medicine.clearFilter")}
                </button>
              )}
            </p>
            <ul className="divide-y divide-sand">
              {shown.map((x) => (
                <li key={x.rxcui} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <SeverityBadge level={x.severity} />
                    <Link to={`/medicine/${x.rxcui}`} className="inline-flex min-h-11 items-center font-medium capitalize underline">{x.name}</Link>
                  </span>
                  <button type="button" onClick={() => addAndGo(asHit(p.rxcui, p.name), asHit(x.rxcui, x.name))}
                          className="min-h-11 rounded-lg border border-border-strong px-3 text-sm">
                    {t("medicine.checkTogether")}
                  </button>
                </li>
              ))}
            </ul>
            {partners.length > shown.length && (
              <button type="button" onClick={() => setShowAll(true)} className="min-h-11 font-medium text-primary underline">
                {t("medicine.showAll", { count: partners.length })}
              </button>
            )}
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-sand bg-surface p-4" aria-labelledby="alerts-h">
        <h3 id="alerts-h" className="font-semibold">{t("medicine.alertsTitle")}</h3>
        <p className="text-sm text-muted">{t("medicine.alertsHelp")}</p>
        {(["IN", "US"] as const).map((r) =>
          years(r).length > 0 ? (
            <ColumnChart key={r} title={t(`medicine.alertsRegion.${r}`)} columns={years(r)}
                         series={[{ key: "n", label: t(`medicine.alertsRegion.${r}`), color: "var(--color-chart-1)" }]}
                         unit={(n) => t("insights.alerts", { count: n })} labelEvery={years(r).length > 8 ? 2 : 1} />
          ) : null,
        )}
        {Object.keys(p.alerts_by_year).length === 0 && <p className="text-sm">{t("medicine.noAlerts")}</p>}
        {p.recent_alerts.length > 0 && (
          <details className="rounded-lg border border-sand">
            <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm font-medium">
              {t("medicine.currentAlerts", { count: p.recent_alerts.length })}
            </summary>
            <ul className="space-y-2 border-t border-sand p-3 text-sm">
              {p.recent_alerts.map((a) => (
                <li key={`${a.dataset}-${a.record_id}`}>
                  <p className="font-medium">{a.product_description}</p>
                  <p className="text-muted">
                    {[t(`region.${a.region}`, a.region), a.classification, a.report_date, a.lot_info].filter(Boolean).join(" · ")}
                  </p>
                  {a.reason && <p>{a.reason}</p>}
                  {a.url && <a href={a.url} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center text-primary underline">{t("results.openSource")}</a>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </section>

      <p className="text-sm text-muted">{p.absence_note}</p>
      <p className="text-xs text-muted">
        {t("insights.sources")}: {p.sources.map((s) => `${s.name}${s.version ? ` (${s.version})` : ""}`).join("; ")}
      </p>
    </article>
  );
}
