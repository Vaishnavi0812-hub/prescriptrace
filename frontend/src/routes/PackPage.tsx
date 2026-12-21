import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { DrugSearch } from "../components/DrugSearch";
import { RecallSection } from "../components/RecallSection";
import { Icon } from "../components/Severity";
import { ApiError, runCheck, type SearchHit } from "../lib/api";
import { useMedications } from "../lib/medications";
import { useRole } from "../lib/role";
import { addStock } from "../lib/stock";
import { expiryStatus, parsePackCode, type PackCode } from "../lib/packcode";

// The browser's built-in barcode reader (Chrome/Edge on Android and desktop, Safari 17+).
interface DetectedBarcode { rawValue: string }
interface BarcodeDetectorLike { detect(source: CanvasImageSource | ImageBitmap): Promise<DetectedBarcode[]> }
type DetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;
const Detector = (globalThis as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
const FORMATS = ["data_matrix", "qr_code", "code_128", "ean_13", "gs1_databar"];

/** Scan the code on a medicine pack: batch and expiry are read, the expiry is checked, and the
 *  batch is compared with official alerts for the chosen medicine. Reading a code does not
 *  prove a pack is genuine (codes can be copied); the inspection checklist helps with that. */
export default function PackPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const role = useRole();
  const { meds, addPicked, setBatch } = useMedications();
  const [code, setCode] = useState<PackCode | null>(null);
  const [typed, setTyped] = useState("");
  const [batch, setBatchText] = useState("");
  const [expiry, setExpiry] = useState(""); // yyyy-mm
  const [medicine, setMedicine] = useState<SearchHit | null>(null);

  const read = (raw: string) => {
    const parsed = parsePackCode(raw);
    setCode(parsed);
    setBatchText(parsed.batch ?? "");
    setExpiry(parsed.expiry ? `${parsed.expiry.year}-${String(parsed.expiry.month).padStart(2, "0")}` : "");
  };

  const check = useMutation({
    mutationFn: () =>
      runCheck(
        [{ id: "pack", text: medicine!.label, selection: { ref: medicine!.ref, label: medicine!.label, ingredients: medicine!.ingredients },
           ...(batch.trim() ? { batch: batch.trim() } : {}) }],
        { age_group: null, pregnant: false, renal: false, hepatic: false },
      ),
  });

  const [ey, em] = expiry.split("-").map(Number);
  const status = ey && em ? expiryStatus({ year: ey, month: em }) : null;
  const batchFlags = check.data?.recalls.flags.filter((f) => f.match === "batch") ?? [];

  return (
    <section className="space-y-5 py-4">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("pack.title")}</h1>
        <p className="text-sm text-muted">{t("pack.intro")}</p>
        <p className="flex items-start gap-2 rounded-xl bg-sev-moderate/15 p-3 text-sm">
          <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
          {t("pack.notProof")}
        </p>
      </header>

      <Scanner onRead={read} />

      <details className="rounded-xl border border-sand bg-surface" open={!Detector}>
        <summary className="flex min-h-12 cursor-pointer items-center px-4 font-medium">{t("pack.typeTitle")}</summary>
        <div className="space-y-2 border-t border-sand p-4">
          <label htmlFor="pack-text" className="block text-sm font-medium">{t("pack.typeLabel")}</label>
          <textarea id="pack-text" value={typed} onChange={(e) => setTyped(e.target.value)} rows={3}
                    placeholder="(01)08901234567890(17)270531(10)AB123"
                    className="w-full rounded-lg border border-border-strong p-3 font-mono text-sm" />
          <button type="button" onClick={() => read(typed)} disabled={typed.trim().length < 3}
                  className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white disabled:opacity-50">
            {t("pack.readText")}
          </button>
        </div>
      </details>

      {code && (
        <section aria-labelledby="read-h" className="space-y-3 rounded-xl border border-sand bg-surface p-4">
          <h2 id="read-h" className="font-semibold">{t("pack.readTitle")}</h2>
          <p className="break-all rounded bg-cream p-2 font-mono text-xs">{code.raw}</p>
          {code.gtin && <p className="text-sm">{t("pack.gtin")}: <span className="font-mono">{code.gtin}</span></p>}
          {!code.batch && !code.expiry && <p className="text-sm text-sev-major-ink">{t("pack.nothingRead")}</p>}
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm font-medium">
              {t("pack.batch")}
              <input value={batch} onChange={(e) => setBatchText(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border-strong px-3 font-mono" />
            </label>
            <label className="text-sm font-medium">
              {t("pack.expiry")}
              <input type="month" value={expiry} onChange={(e) => setExpiry(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-border-strong px-2" />
            </label>
          </div>
          <p className="text-xs text-muted">{t("pack.confirmFields")}</p>
          {status && (
            <p role="status" className={`flex items-start gap-2 rounded-lg p-3 font-semibold ${status === "expired" ? "bg-sev-contraindicated/10" : status === "soon" ? "bg-sev-moderate/15" : "bg-primary/10"}`}>
              <Icon name={status === "expired" ? "stop" : status === "soon" ? "alert" : "check"} className={`mt-0.5 h-5 w-5 shrink-0 ${status === "expired" ? "text-sev-contraindicated" : status === "soon" ? "text-sev-moderate-ink" : "text-primary"}`} />
              {t(`pack.expiryStatus.${status}`, { date: new Date(ey!, em! - 1, 1).toLocaleDateString(undefined, { month: "long", year: "numeric" }) })}
            </p>
          )}
        </section>
      )}

      {code && (
        <section aria-labelledby="which-h" className="space-y-3 rounded-xl border border-sand bg-surface p-4">
          <h2 id="which-h" className="font-semibold">{t("pack.whichMedicine")}</h2>
          {meds.filter((m) => m.picked).length > 0 && (
            <div className="flex flex-wrap gap-2">
              {meds.filter((m) => m.picked).map((m) => (
                <button key={m.id} type="button" aria-pressed={medicine?.ref === m.picked!.ref && medicine?.label === m.picked!.label}
                        onClick={() => setMedicine({ label: m.picked!.label, kind: "list", ingredients: m.picked!.ingredients, ingredient_names: m.picked!.ingredientNames, ref: m.picked!.ref ?? "", source: "list" })}
                        className={`min-h-11 rounded-full border px-3 text-sm ${medicine?.label === m.picked!.label ? "border-primary bg-primary text-white" : "border-border-strong"}`}>
                  {m.text}
                </button>
              ))}
            </div>
          )}
          <DrugSearch onPick={setMedicine} onType={() => undefined} typedHint={false} label={t("pack.searchMedicine")} />
          {medicine && <p className="text-sm">{t("pack.chosen", { name: medicine.label })}</p>}
          <button type="button" disabled={!medicine || check.isPending} onClick={() => check.mutate()}
                  className="min-h-12 w-full rounded-xl bg-primary px-4 font-semibold text-white disabled:opacity-50">
            {check.isPending ? t("pack.checking") : t("pack.checkPack")}
          </button>
          {check.isError && <p role="alert" className="text-sm">{check.error instanceof ApiError ? check.error.message : t("pack.offline")}</p>}
        </section>
      )}

      {check.data && medicine && (
        <div className="space-y-4" aria-live="polite">
          <p className={`flex items-start gap-2 rounded-xl p-4 font-semibold ${batchFlags.length ? "bg-sev-contraindicated/10" : "bg-primary/10"}`}>
            <Icon name={batchFlags.length ? "stop" : "check"} className={`mt-0.5 h-5 w-5 shrink-0 ${batchFlags.length ? "text-sev-contraindicated" : "text-primary"}`} />
            {batch.trim()
              ? batchFlags.length ? t("pack.batchListed", { batch: batch.trim() }) : t("pack.batchNotListed", { batch: batch.trim() })
              : t("pack.noBatch")}
          </p>
          <RecallSection recalls={check.data.recalls} />
          {role === "pharmacist" && batch.trim() && (
            <button type="button" onClick={() => { addStock(medicine, batch, expiry); navigate("/"); }}
                    className="min-h-12 w-full rounded-xl border-2 border-primary px-4 font-semibold text-primary">
              {t("stock.addScanned")}
            </button>
          )}
          <button type="button" onClick={() => {
                    const existing = meds.find((m) => m.picked?.ref === medicine.ref && m.picked?.label === medicine.label);
                    if (existing) setBatch(existing.id, batch.trim());
                    else addPicked(medicine, batch.trim());
                    navigate("/check");
                  }}
                  className="min-h-11 font-medium text-primary underline">
            {t("pack.addToList")}
          </button>
        </div>
      )}
    </section>
  );
}

/** Camera (live) or a photo of the code, read by the browser's barcode detector. */
function Scanner({ onRead }: { onRead: (raw: string) => void }) {
  const { t } = useTranslation();
  const video = useRef<HTMLVideoElement>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stream = useRef<MediaStream | null>(null);

  const stop = () => {
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    setRunning(false);
  };
  useEffect(() => stop, []);

  useEffect(() => {
    if (!running || !Detector) return;
    const detector = new Detector({ formats: FORMATS });
    let alive = true;
    const tick = async () => {
      if (!alive || !video.current) return;
      try {
        const found = await detector.detect(video.current);
        if (found[0]?.rawValue) {
          onRead(found[0].rawValue);
          stop();
          navigator.vibrate?.(80);
          return;
        }
      } catch {
        // frame not ready yet
      }
      if (alive) setTimeout(() => void tick(), 250);
    };
    void tick();
    return () => {
      alive = false;
    };
  }, [running, onRead]);

  const start = async () => {
    setError(null);
    try {
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      setRunning(true);
      requestAnimationFrame(() => {
        if (video.current && stream.current) {
          video.current.srcObject = stream.current;
          void video.current.play();
        }
      });
    } catch {
      setError(t("pack.cameraBlocked"));
    }
  };

  const fromPhoto = async (file: File | undefined) => {
    if (!file || !Detector) return;
    try {
      const found = await new Detector({ formats: FORMATS }).detect(await createImageBitmap(file));
      if (found[0]?.rawValue) onRead(found[0].rawValue);
      else setError(t("pack.noCodeInPhoto"));
    } catch {
      setError(t("pack.noCodeInPhoto"));
    }
  };

  if (!Detector) {
    return <p className="rounded-xl border border-sand bg-surface p-4 text-sm">{t("pack.unsupported")}</p>;
  }
  return (
    <div className="space-y-3 rounded-xl border border-sand bg-surface p-4">
      {running ? (
        <div className="space-y-2">
          <div className="relative overflow-hidden rounded-lg bg-espresso">
            <video ref={video} muted playsInline className="block w-full" aria-label={t("pack.cameraView")} />
            <div className="pointer-events-none absolute inset-8 rounded-lg border-4 border-white/80" aria-hidden="true" />
          </div>
          <p className="text-sm" role="status">{t("pack.pointCamera")}</p>
          <button type="button" onClick={stop} className="min-h-11 rounded-lg border border-border-strong px-4">{t("pack.stopCamera")}</button>
        </div>
      ) : (
        <div className="grid gap-2">
          <button type="button" onClick={() => void start()} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-lg font-semibold text-white hover:bg-primary-hover">
            {t("pack.startCamera")}
          </button>
          <label className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border-2 border-primary px-4 font-semibold text-primary">
            {t("pack.fromPhoto")}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => void fromPhoto(e.target.files?.[0])} />
          </label>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-sev-major-ink">{error}</p>}
      <p className="text-xs text-muted">{t("pack.cameraPrivacy")}</p>
    </div>
  );
}
