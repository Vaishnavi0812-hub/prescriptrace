import { useMemo, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

import type { CheckResponse, Finding, Severity } from "../../lib/api";
import { Icon, SeverityBadge } from "../Severity";
import { SEVERITY_FILL, SEVERITY_ICON, findingAnchor } from "./SeverityOverview";
import { useElementWidth } from "./useElementWidth";

const RANK: Record<Severity, number> = { contraindicated: 0, major: 1, moderate: 2, minor: 3, unknown: 4 };
const WIDTH: Record<Severity, number> = { contraindicated: 6, major: 4.5, moderate: 3, minor: 2, unknown: 2 };
const DASH: Partial<Record<Severity, string>> = { minor: "6 4", unknown: "2 4" };
const NODE_R = 20;

type Selection = { kind: "node"; id: string } | { kind: "edge"; key: string } | { kind: "group"; id: string } | null;

interface Edge {
  key: string;
  a: string;
  b: string;
  severity: Severity;
  findings: Finding[];
}

/** Medicines as dots, warnings between two medicines as lines (thicker = more serious; colour,
 *  icon and label in the legend and details). Tap a dot or a line to see its warnings. */
export function InteractionMap({ data }: { data: CheckResponse }) {
  const { t } = useTranslation();
  const [ref, width] = useElementWidth<HTMLDivElement>(340);
  const [sel, setSel] = useState<Selection>(null);
  const [list, setList] = useState(false);

  const meds = data.medicines;
  const label = (id: string) => meds.find((m) => m.id === id)?.text ?? id;
  const alerted = useMemo(() => {
    const out = new Map<string, "serious" | "warning">();
    for (const f of data.recalls.flags) {
      if (f.level === "serious") out.set(f.medicine_id, "serious");
      else if (f.level === "warning" && !out.has(f.medicine_id)) out.set(f.medicine_id, "warning");
    }
    return out;
  }, [data.recalls.flags]);

  const edges = useMemo(() => {
    const byPair = new Map<string, Edge>();
    for (const f of data.findings) {
      const ids = [...new Set(f.medicines)];
      if (ids.length !== 2) continue;
      const [a, b] = ids.sort() as [string, string];
      const key = `${a}|${b}`;
      const edge = byPair.get(key) ?? { key, a, b, severity: f.severity, findings: [] };
      edge.findings.push(f);
      if (RANK[f.severity] < RANK[edge.severity]) edge.severity = f.severity;
      byPair.set(key, edge);
    }
    return [...byPair.values()].sort((x, y) => RANK[y.severity] - RANK[x.severity]); // serious drawn last (on top)
  }, [data.findings]);
  const groups = data.findings.filter((f) => new Set(f.medicines).size > 2);

  if (meds.length < 2) return null;

  const height = meds.length === 2 ? 150 : Math.min(300, Math.max(240, width * 0.75));
  const cx = width / 2;
  const cy = height / 2 - 8; // room for the bottom labels
  // Labels sit centred under each dot, so the circle only needs room for the dots themselves.
  const radius = meds.length === 2 ? Math.min(width / 2 - 60, 110) : Math.min(width / 2 - NODE_R - 8, height / 2 - 44);
  const pos = new Map(
    meds.map((m, i) => {
      const angle = meds.length === 2 ? Math.PI * i : -Math.PI / 2 + (2 * Math.PI * i) / meds.length;
      return [m.id, { x: cx + radius * Math.cos(angle), y: cy + radius * Math.sin(angle), angle }];
    }),
  );

  const nodeEdges = (id: string) => edges.filter((e) => e.a === id || e.b === id);
  const lit = (e: Edge): boolean => {
    if (!sel) return true;
    if (sel.kind === "edge") return sel.key === e.key;
    if (sel.kind === "node") return e.a === sel.id || e.b === sel.id;
    return false;
  };
  const nodeLit = (id: string): boolean => {
    if (!sel) return true;
    if (sel.kind === "node") return sel.id === id || nodeEdges(sel.id).some((e) => e.a === id || e.b === id);
    if (sel.kind === "edge") return sel.key.split("|").includes(id);
    return groups.find((g) => g.id === sel.id)?.medicines.includes(id) ?? false;
  };
  const toggle = (next: Exclude<Selection, null>) =>
    setSel((cur) => (cur && JSON.stringify(cur) === JSON.stringify(next) ? null : next));
  const keys = (next: Exclude<Selection, null>) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      toggle(next);
    }
  };
  const present = [...new Set(edges.map((e) => e.severity))].sort((a, b) => RANK[a] - RANK[b]);

  const selected: Finding[] =
    sel?.kind === "edge"
      ? (edges.find((e) => e.key === sel.key)?.findings ?? [])
      : sel?.kind === "node"
        ? nodeEdges(sel.id).flatMap((e) => e.findings).sort((x, y) => RANK[x.severity] - RANK[y.severity])
        : sel?.kind === "group"
          ? groups.filter((g) => g.id === sel.id)
          : [];

  return (
    <section aria-labelledby="map-h" className="space-y-2 rounded-xl border border-sand bg-surface p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 id="map-h" className="font-semibold">{t("map.title")}</h2>
          <p className="text-sm text-muted">{t("map.help")}</p>
        </div>
        <button type="button" onClick={() => setList((v) => !v)} aria-pressed={list}
                className="min-h-11 shrink-0 rounded-lg border border-border-strong px-3 text-sm">
          {list ? t("map.showMap") : t("map.showList")}
        </button>
      </div>

      {present.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label={t("map.legend")}>
          {present.map((s) => (
            <li key={s} className="flex items-center gap-1.5">
              <svg width="28" height="10" aria-hidden="true">
                <line x1="2" x2="26" y1="5" y2="5" stroke={SEVERITY_FILL[s]} strokeWidth={WIDTH[s]} strokeDasharray={DASH[s]} strokeLinecap="round" />
              </svg>
              <Icon name={SEVERITY_ICON[s]} />
              {t(`severity.${s}`)}
            </li>
          ))}
          {alerted.size > 0 && (
            <li className="flex items-center gap-1.5">
              <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-sev-contraindicated text-[10px] font-bold text-white" aria-hidden="true">!</span>
              {t("map.alertBadge")}
            </li>
          )}
        </ul>
      )}

      {list ? (
        <ul className="space-y-2 text-sm">
          {meds.map((m) => {
            const own = nodeEdges(m.id);
            return (
              <li key={m.id} className="rounded-lg border border-sand p-2">
                <p className="font-semibold">
                  {m.text}
                  {alerted.has(m.id) && <span className="ml-2 text-sev-contraindicated">({t("map.alertBadge")})</span>}
                </p>
                {own.length === 0 ? (
                  <p className="text-muted">{t("map.noLinks")}</p>
                ) : (
                  <ul className="list-disc pl-5">
                    {own.map((e) => (
                      <li key={e.key}>
                        {label(e.a === m.id ? e.b : e.a)}: {t(`severity.${e.severity}`)}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <div ref={ref}>
          <svg width={width} height={height} role="group" aria-label={t("map.title")} className="block">
            {edges.map((e) => {
              const p = pos.get(e.a)!;
              const q = pos.get(e.b)!;
              const name = t("map.edgeLabel", { a: label(e.a), b: label(e.b), level: t(`severity.${e.severity}`) });
              return (
                <g key={e.key} opacity={lit(e) ? 1 : 0.15} className="cursor-pointer"
                   role="button" tabIndex={0} aria-label={name} aria-pressed={sel?.kind === "edge" && sel.key === e.key}
                   onClick={() => toggle({ kind: "edge", key: e.key })} onKeyDown={keys({ kind: "edge", key: e.key })}>
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="transparent" strokeWidth={22} />
                  <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke={SEVERITY_FILL[e.severity]} strokeWidth={WIDTH[e.severity]}
                        strokeDasharray={DASH[e.severity]} strokeLinecap="round" />
                </g>
              );
            })}
            {meds.map((m) => {
              const p = pos.get(m.id)!;
              const text = truncate(m.text, 16);
              const half = text.length * 3.6 + 2; // ~7 px per character at 12 px
              const lx = Math.min(Math.max(p.x, half), width - half); // never clipped at the edges
              const ly = p.y + NODE_R + 16;
              const n = nodeEdges(m.id).length;
              const active = sel?.kind === "node" && sel.id === m.id;
              return (
                <g key={m.id} opacity={nodeLit(m.id) ? 1 : 0.3} className="cursor-pointer" role="button" tabIndex={0}
                   aria-describedby="map-node-hint" aria-pressed={active}
                   onClick={() => toggle({ kind: "node", id: m.id })} onKeyDown={keys({ kind: "node", id: m.id })}>
                  <circle cx={p.x} cy={p.y} r={NODE_R + 6} fill="transparent" />
                  <circle cx={p.x} cy={p.y} r={NODE_R} fill="var(--color-surface)" stroke="var(--color-primary)" strokeWidth={active ? 4 : 2} />
                  <text x={p.x} y={p.y + 5} textAnchor="middle" className="fill-espresso text-[13px] font-semibold">{n}</text>
                  {alerted.has(m.id) && (
                    <g aria-hidden="true">
                      <circle cx={p.x + NODE_R * 0.75} cy={p.y - NODE_R * 0.75} r={8} fill="var(--color-sev-contraindicated)" stroke="var(--color-surface)" strokeWidth={2} />
                      <text x={p.x + NODE_R * 0.75} y={p.y - NODE_R * 0.75 + 4} textAnchor="middle" className="fill-white text-[11px] font-bold">!</text>
                    </g>
                  )}
                  <text x={lx} y={ly} textAnchor="middle" className="fill-espresso text-[12px]">{text}</text>
                </g>
              );
            })}
          </svg>
          <p id="map-node-hint" className="text-xs text-muted">{t("map.nodeHint")}</p>
        </div>
      )}

      {groups.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm font-medium">{t("map.groups")}</p>
          <ul className="flex flex-wrap gap-2">
            {groups.map((g) => (
              <li key={g.id}>
                <button type="button" onClick={() => toggle({ kind: "group", id: g.id })}
                        aria-pressed={sel?.kind === "group" && sel.id === g.id}
                        className={`min-h-11 rounded-full border px-3 text-left text-sm ${sel?.kind === "group" && sel.id === g.id ? "border-primary bg-cream" : "border-sand"}`}>
                  {g.title} · {t("map.medicinesCount", { count: new Set(g.medicines).size })}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {sel && (
        <div className="space-y-2 rounded-lg bg-cream p-3" aria-live="polite">
          {sel.kind === "node" && (
            <p className="font-semibold">
              {label(sel.id)}
              {alerted.has(sel.id) && <span className="block text-sm font-normal">{t("map.hasAlert")}</span>}
            </p>
          )}
          {selected.length === 0 ? (
            <p className="text-sm">{t("map.noLinks")}</p>
          ) : (
            <ul className="space-y-2">
              {selected.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="flex flex-wrap items-center gap-2">
                    <SeverityBadge level={f.severity} />
                    <span className="text-sm font-medium">{f.title}</span>
                  </span>
                  <button type="button" className="min-h-11 text-sm font-medium text-primary underline"
                          onClick={() => {
                            const el = document.getElementById(findingAnchor(f.id));
                            el?.closest("details")?.setAttribute("open", "");
                            el?.scrollIntoView({ behavior: "smooth", block: "start" });
                            el?.focus({ preventScroll: true });
                          }}>
                    {t("map.readMore")}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}

function truncate(text: string, n: number): string {
  return text.length > n ? `${text.slice(0, n - 1)}…` : text;
}
