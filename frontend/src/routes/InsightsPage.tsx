import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { BarList, StatTile } from "../components/charts/BarList";
import { ColumnChart, type Series } from "../components/charts/ColumnChart";
import { Skeleton } from "../components/Skeleton";
import { ApiError, fetchInsights } from "../lib/api";

type Region = "IN" | "US";
const PERIODS = [12, 36, 0] as const; // months; 0 = everything we hold

const SERIES: Record<Region, Series[]> = {
  IN: [
    { key: "NSQ", label: "", color: "var(--color-chart-1)" },
    { key: "Spurious", label: "", color: "var(--color-chart-2)" },
  ],
  US: [
    { key: "Class I", label: "", color: "var(--color-ramp-3)" },
    { key: "Class II", label: "", color: "var(--color-ramp-2)" },
    { key: "Class III", label: "", color: "var(--color-ramp-1)" },
    { key: "Other", label: "", color: "var(--color-chart-other)" },
  ],
};

/** Official alerts over time: how many, what kind, and which medicines appear most. */
export default function InsightsPage() {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const [region, setRegion] = useState<Region>("IN");
  const [months, setMonths] = useState<number>(12);
  const { data, error, isPending, isFetching } = useQuery({
    queryKey: ["insights", region, months],
    queryFn: ({ signal }) => fetchInsights(region, months, signal),
    placeholderData: keepPreviousData, // keep the old chart (faded) while the new slice loads
    staleTime: 10 * 60_000,
  });

  const monthName = (iso: string, style: "short" | "long") =>
    new Date(`${iso}T00:00:00`).toLocaleDateString(i18n.language, { month: style, year: style === "long" ? "numeric" : undefined });
  const series = SERIES[region].map((s) => ({ ...s, label: t(`insights.class.${s.key}`) }));
  const columns = (data?.months ?? []).map((m) => {
    const values: Record<string, number> = {};
    for (const [k, v] of Object.entries(m.by_class)) {
      const key = series.some((s) => s.key === k) ? k : "Other";
      values[key] = (values[key] ?? 0) + v;
    }
    return { key: m.month, short: axisLabel(m.month, data?.months.length ?? 0), long: monthName(m.month, "long"), values };
  });
  // Axis: every month for a year; every 6th month for 3 years; each January (as the year) beyond.
  function axisLabel(iso: string, count: number): string {
    const d = new Date(`${iso}T00:00:00`);
    if (count <= 12) return monthName(iso, "short");
    if (count <= 36) return d.getMonth() % 6 === 0 ? `${monthName(iso, "short")} ${String(d.getFullYear()).slice(2)}` : "";
    const step = Math.max(1, Math.ceil(count / 12 / 6)); // at most ~6 year labels at phone width
    return d.getMonth() === 0 && d.getFullYear() % step === 0 ? String(d.getFullYear()) : "";
  }
  const shown = series.filter((s) => columns.some((c) => (c.values[s.key] ?? 0) > 0));
  const latest = data?.months[data.months.length - 1];
  const special = region === "IN" ? (data?.by_class.Spurious ?? 0) : (data?.by_class["Class I"] ?? 0);

  return (
    <section className="space-y-5 py-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("insights.title")}</h1>
        <p className="text-sm text-muted">{t("insights.intro")}</p>
      </header>

      {/* One filter row, above everything it scopes. */}
      <div className="flex flex-wrap gap-3">
        <Segmented
          label={t("insights.region")}
          value={region}
          options={[{ value: "IN", label: t("insights.india") }, { value: "US", label: t("insights.usa") }]}
          onChange={(v) => setRegion(v as Region)}
        />
        <Segmented
          label={t("insights.period")}
          value={String(months)}
          options={PERIODS.map((p) => ({ value: String(p), label: t(`insights.periods.${p}`) }))}
          onChange={(v) => setMonths(Number(v))}
        />
      </div>

      {isPending && <Skeleton lines={6} />}
      {error && (
        <p role="alert" className="rounded-xl border border-sand bg-surface p-4">
          {error instanceof ApiError ? error.message : t("insights.offline")}
        </p>
      )}

      {data && (
        <div className={`space-y-5 transition-opacity ${isFetching ? "opacity-60" : ""}`} aria-busy={isFetching}>
          <div className="grid grid-cols-2 gap-3">
            <StatTile label={t("insights.total")} value={data.total.toLocaleString()} note={t("insights.between", { from: monthName(data.start, "long"), to: monthName(data.end, "long") })} />
            <StatTile label={region === "IN" ? t("insights.spurious") : t("insights.classOne")} value={special.toLocaleString()} note={region === "IN" ? t("insights.spuriousNote") : t("insights.classOneNote")} />
            <StatTile label={t("insights.latestMonth")} value={(latest?.total ?? 0).toLocaleString()} note={latest ? monthName(latest.month, "long") : undefined} />
            <StatTile label={t("insights.linked")} value={`${Math.round(data.linked_share * 100)}%`} note={t("insights.linkedNote")} />
          </div>

          <div className="rounded-xl border border-sand bg-surface p-4">
            <ColumnChart
              title={region === "IN" ? t("insights.chartIndia") : t("insights.chartUs")}
              columns={columns}
              series={shown}
              unit={(n) => t("insights.alerts", { count: n })}
              labelEvery={1}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-sand bg-surface p-4">
            <h2 className="font-semibold">{t("insights.topTitle")}</h2>
            <p id="top-help" className="text-sm text-muted">{t("insights.topHelp")}</p>
            {data.top_ingredients.length === 0 ? (
              <p className="text-sm">{t("insights.none")}</p>
            ) : (
              <BarList
                items={data.top_ingredients.map((i) => ({
                  key: i.rxcui,
                  label: <span className="font-medium capitalize">{i.name}</span>,
                  value: i.alerts,
                }))}
                onSelect={(rx) => navigate(`/medicine/${rx}`)}
                describedBy="top-help"
              />
            )}
          </div>

          <p className="rounded-xl bg-sev-moderate/15 p-3 text-sm">{data.caveat}</p>
          <p className="text-xs text-muted">
            {t("insights.sources")}: {data.sources.map((s) => `${s.name}${s.version ? ` (${s.version})` : ""}`).join("; ")}
          </p>
        </div>
      )}
    </section>
  );
}

export function Segmented({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-xl border border-border-strong bg-surface p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-11 rounded-lg px-3 text-sm font-medium ${value === o.value ? "bg-primary text-white" : "text-espresso hover:bg-cream"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
