import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { checkStock, normaliseLines, type SearchHit, type StockResult } from "../../lib/api";
import { matchAlert, useLive, watchlist } from "../../lib/live";
import {
  addStock, byUrgency, clearStock, MAX_STOCK, parseStockLine, removeStock, stockAsMeds, stockStatus, useStock,
  type StockItem, type StockStatus,
} from "../../lib/stock";
import { CheckTool } from "../CheckTool";
import { DrugSearch } from "../DrugSearch";
import { EvidenceDetails } from "../FindingCard";
import { Icon, type IconName } from "../Severity";
import { Stat } from "./Stat";

const LOOK: Record<StockStatus, { icon: IconName; ink: string; stripe: string }> = {
  listed: { icon: "stop", ink: "text-sev-contraindicated", stripe: "border-l-sev-contraindicated" },
  expired: { icon: "stop", ink: "text-sev-contraindicated", stripe: "border-l-sev-contraindicated" },
  soon: { icon: "alert", ink: "text-sev-moderate-ink", stripe: "border-l-sev-moderate" },
  unchecked: { icon: "question", ink: "text-muted", stripe: "border-l-sand" },
  pending: { icon: "question", ink: "text-muted", stripe: "border-l-sand" },
  clear: { icon: "check", ink: "text-primary", stripe: "border-l-primary" },
};

/** Pharmacist home: check a prescription for a patient, then watch the shelf's batches. */
export function PharmacistHome() {
  const { t } = useTranslation();
  const stock = useStock();
  const live = useLive();
  const check = useQuery({
    // Asked again when the shelf changes, or when the server has refreshed the alert lists.
    queryKey: ["stock", stock.map((s) => [s.id, s.batch]), live.status?.last_check_at ?? null, live.incoming.length],
    queryFn: ({ signal }) =>
      checkStock(stock.map((s) => ({ id: s.id, selection: { ref: s.ref, label: s.label, ingredients: s.ingredients }, batch: s.batch || null })), signal),
    enabled: stock.length > 0,
    placeholderData: (previous) => previous,
    staleTime: 5 * 60_000,
    retry: 1,
    networkMode: "always",
  });
  const results = new Map((check.data?.results ?? []).map((r) => [r.id, r]));
  const rows = stock
    .map((item) => ({ item, result: results.get(item.id), status: stockStatus(item, results.get(item.id)) }))
    .sort((a, b) => byUrgency(a.status, b.status) || a.item.label.localeCompare(b.item.label));
  const count = (s: StockStatus) => rows.filter((r) => r.status === s).length;
  const watched = watchlist(stockAsMeds(stock), []);
  const arrived = live.incoming.filter((a) => matchAlert(a, watched).some((m) => m.how === "brand"));

  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("home.checkPrescription")}</h1>
        <p className="text-sm text-muted">{t("home.checkIntro")}</p>
        <a href="#shelf" className={`flex min-h-11 items-center gap-2 text-sm font-medium underline ${count("listed") ? "text-sev-contraindicated" : "text-primary"}`}>
          {count("listed") > 0 && <Icon name="stop" className="h-4 w-4 shrink-0" />}
          {count("listed") > 0 ? t("home.shelfAlert", { count: count("listed") }) : t("home.shelfLink")}
        </a>
      </header>

      <CheckTool />

      <div id="shelf" className="space-y-1 border-t border-sand pt-6">
        <h2 className="text-2xl font-bold">{t("stock.title")}</h2>
        <p className="text-sm text-muted">{t("stock.intro")}</p>
      </div>

      {stock.length > 0 && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label={t("stock.summary")}>
          <Stat icon="stop" ink="text-sev-contraindicated" value={check.data ? count("listed") : "–"} label={t("stock.stat.listed")} />
          <Stat icon="warning" ink="text-sev-major-ink" value={count("expired")} label={t("stock.stat.expired")} />
          <Stat icon="alert" ink="text-sev-moderate-ink" value={count("soon")} label={t("stock.stat.soon")} />
          <Stat icon="question" ink="text-muted" value={count("unchecked") + count("pending")} label={t("stock.stat.unchecked")} />
        </ul>
      )}
      {check.isError && <p role="alert" className="rounded-xl bg-sev-moderate/15 p-3 text-sm font-medium">{t("stock.offline")}</p>}
      {arrived.length > 0 && (
        <p role="status" className="flex items-start gap-2 rounded-xl border-2 border-sev-major bg-surface p-3 font-medium">
          <Icon name="warning" className="mt-0.5 h-5 w-5 shrink-0 text-sev-major-ink" />
          <span>
            {t("stock.arrived", { count: arrived.length })}{" "}
            <Link to="/live" className="inline-flex min-h-11 items-center text-primary underline">{t("nav.live")}</Link>
          </span>
        </p>
      )}

      <section aria-labelledby="shelf-h" className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 id="shelf-h" className="text-lg font-bold">{t("stock.shelf", { count: stock.length })}</h3>
          {stock.length > 0 && <ClearButton />}
        </div>
        {stock.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border-strong p-4 text-muted">{t("stock.empty")}</p>
        ) : (
          <ul className="space-y-2">
            {rows.map((r) => <Row key={r.item.id} {...r} />)}
          </ul>
        )}
        <p className="text-sm text-muted">{t("stock.limits")}</p>
      </section>

      <AddPack full={stock.length >= MAX_STOCK} />
    </div>
  );
}

function Row({ item, result, status }: { item: StockItem; result?: StockResult; status: StockStatus }) {
  const { t } = useTranslation();
  const look = LOOK[status];
  const flag = result?.batch_flags[0];
  return (
    <li className={`rounded-xl border border-l-8 border-sand bg-surface p-3 ${look.stripe}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-semibold break-words">{item.label}</p>
          <p className="text-sm text-muted">
            {t("recalls.batch")}: {item.batch || "—"}
            {item.expiry && <> · {t("stock.expires", { date: item.expiry.split("-").reverse().join("/") })}</>}
          </p>
        </div>
        <button type="button" onClick={() => removeStock(item.id)} aria-label={t("check.remove", { name: `${item.label} ${item.batch}` })}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-xl text-muted hover:bg-cream">
          <span aria-hidden="true">×</span>
        </button>
      </div>
      <p className={`flex items-start gap-1.5 text-sm font-semibold ${look.ink}`}>
        <Icon name={look.icon} className="mt-0.5 h-4 w-4 shrink-0" />
        {t(`stock.status.${status}`)}
      </p>
      {/* An expired or soon-to-expire pack can also have a batch nobody could compare. */}
      {result && !result.batch_checked && status !== "unchecked" && <p className="text-sm">{t("stock.status.unchecked")}</p>}
      {flag && (
        <div className="mt-2 text-sm">
          <p>{flag.kind}: {flag.product_description}</p>
          {flag.reason && <p>{t("recalls.reason")}: {flag.reason}</p>}
          <p className="mt-1 font-medium">{flag.consider}</p>
          <EvidenceDetails evidence={result!.batch_flags.map((f) => f.evidence)} />
        </div>
      )}
      {!flag && result !== undefined && result.product_alerts > 0 && (
        <p className="text-sm text-muted">{t("stock.otherBatches", { count: result.product_alerts })}</p>
      )}
    </li>
  );
}

function ClearButton() {
  const { t } = useTranslation();
  const [sure, setSure] = useState(false);
  return (
    <button type="button" onBlur={() => setSure(false)} onClick={() => (sure ? clearStock() : setSure(true))}
            className="min-h-11 px-2 text-sm font-medium text-primary underline">
      {t(sure ? "stock.clearSure" : "stock.clear")}
    </button>
  );
}

/** Add one pack, or paste a list. Unclear names are handed back, never guessed. */
function AddPack({ full }: { full: boolean }) {
  const { t } = useTranslation();
  const [hit, setHit] = useState<SearchHit | null>(null);
  const [batch, setBatch] = useState("");
  const [expiry, setExpiry] = useState("");
  const [note, setNote] = useState("");
  const [list, setList] = useState("");
  const paste = useMutation({
    mutationFn: async () => {
      const lines = list.split("\n").filter((l) => l.trim());
      const parsed = lines.slice(0, 20).map((line) => ({ line, row: parseStockLine(line) }));
      const good = parsed.filter((p) => p.row);
      const names = good.length ? (await normaliseLines(good.map((p) => p.row!.name.slice(0, 120)))).results : [];
      const left = parsed.filter((p) => !p.row).map((p) => p.line);
      let added = 0;
      good.forEach((p, i) => {
        const r = names[i];
        const ok = r?.status === "resolved" && r.best && addStock({ ...r.best, label: p.row!.name }, p.row!.batch, p.row!.expiry);
        if (ok) added += 1;
        else left.push(p.line);
      });
      return { added, left: [...left, ...lines.slice(20)] };
    },
    onSuccess: ({ left }) => setList(left.join("\n")),
  });
  const field = "mt-1 min-h-11 w-full rounded-lg border border-border-strong px-3";
  return (
    <section aria-labelledby="add-pack-h" className="space-y-3 rounded-xl border border-sand bg-surface p-4">
      <h3 id="add-pack-h" className="font-semibold">{t("stock.addTitle")}</h3>
      {full && <p role="status" className="text-sm font-medium">{t("stock.full", { max: MAX_STOCK })}</p>}
      <DrugSearch onPick={(h) => { setHit(h); setNote(""); }} onType={() => undefined} typedHint={false} label={t("stock.medicine")} />
      {hit && <p className="text-sm">{t("pack.chosen", { name: hit.label })}</p>}
      <div className="grid grid-cols-2 gap-3">
        <label className="text-sm font-medium">
          {t("pack.batch")}
          <input value={batch} maxLength={40} autoCapitalize="characters" className={field}
                 onChange={(e) => setBatch(e.target.value.replace(/[^A-Za-z0-9 ./_-]/g, ""))} />
        </label>
        <label className="text-sm font-medium">
          {t("pack.expiry")}
          <input type="month" value={expiry} onChange={(e) => setExpiry(e.target.value)} className={field} />
        </label>
      </div>
      <button type="button" disabled={!hit || !batch.trim() || full}
              onClick={() => {
                const ok = addStock(hit!, batch, expiry);
                setNote(t(ok ? "stock.added" : "stock.duplicate", { name: hit!.label }));
                if (ok) { setHit(null); setBatch(""); setExpiry(""); }
              }}
              className="min-h-12 w-full rounded-xl bg-primary px-4 font-semibold text-white disabled:opacity-50">
        {t("stock.add")}
      </button>
      {note && <p role="status" className="text-sm font-medium">{note}</p>}
      <details>
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium text-primary underline">{t("stock.pasteTitle")}</summary>
        <label className="block text-sm">
          {t("stock.pasteHelp")}
          <textarea rows={4} value={list} onChange={(e) => setList(e.target.value)} placeholder="Telma 40, K18230707, 05/2027"
                    className="mt-1 w-full rounded-lg border border-border-strong p-3 font-mono text-sm" />
        </label>
        <button type="button" disabled={!list.trim() || paste.isPending || full} onClick={() => paste.mutate()}
                className="mt-2 min-h-11 rounded-lg bg-primary px-4 font-semibold text-white disabled:opacity-50">
          {t("stock.pasteAdd")}
        </button>
        {paste.data && (
          <p role="status" className="mt-2 text-sm font-medium">
            {t("stock.pasteAdded", { count: paste.data.added })}{" "}
            {paste.data.left.length > 0 && t("stock.pasteLeft", { count: paste.data.left.length })}
          </p>
        )}
        {paste.isError && <p role="alert" className="mt-2 text-sm">{t("check.recogniseFailed")}</p>}
      </details>
    </section>
  );
}
