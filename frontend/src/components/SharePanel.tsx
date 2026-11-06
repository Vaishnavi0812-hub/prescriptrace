import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useMedications } from "../lib/medications";
import { encodeQr, qrSvgPath } from "../lib/qr";
import { shareUrl } from "../lib/share";
import { Icon } from "./Severity";

/** Share this medicine list with the prescriber: a QR code to scan across the counter, a link to
 *  send. The list is inside the link; nothing is uploaded or stored. */
export function SharePanel() {
  const { t } = useTranslation();
  const { meds, context } = useMedications();
  const [open, setOpen] = useState(false);
  const [withContext, setWithContext] = useState(false);
  const [copied, setCopied] = useState(false);
  const hasContext = Boolean(context.age_group || context.pregnant || context.renal || context.hepatic);
  const url = useMemo(() => shareUrl(meds, withContext ? context : null), [meds, context, withContext]);
  const qr = useMemo(() => (open ? qrSvgPath(encodeQr(url)) : null), [open, url]);

  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="min-h-11 rounded-lg border border-border-strong bg-surface px-3 text-sm font-medium">
        {t("share.button")}
      </button>
    );
  }
  return (
    <section aria-labelledby="share-h" className="w-full space-y-3 rounded-xl border-2 border-primary bg-surface p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 id="share-h" className="font-semibold">{t("share.title")}</h2>
        <button type="button" onClick={() => setOpen(false)} className="min-h-11 px-2 text-sm text-muted underline">{t("inspect.close")}</button>
      </div>
      <p className="flex items-start gap-2 text-sm">
        <Icon name="info" className="mt-0.5 h-4 w-4 shrink-0" />
        {t("share.privacy")}
      </p>
      {hasContext && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={withContext} onChange={(e) => setWithContext(e.target.checked)} className="h-5 w-5" />
          {t("share.includeContext")}
        </label>
      )}
      {qr && (
        <figure className="mx-auto w-56">
          <svg viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={t("share.qrAlt")} className="block w-full rounded bg-white" shapeRendering="crispEdges">
            <rect width={qr.size} height={qr.size} fill="#ffffff" />
            <path d={qr.path} fill="var(--color-espresso)" />
          </svg>
          <figcaption className="mt-1 text-center text-xs text-muted">{t("share.qrHelp")}</figcaption>
        </figure>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="min-h-11 rounded-lg bg-primary px-4 font-semibold text-white"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    setCopied(true);
                  } catch {
                    setCopied(false);
                  }
                }}>
          {copied ? t("share.copied") : t("share.copy")}
        </button>
        {typeof navigator.share === "function" && (
          <button type="button" className="min-h-11 rounded-lg border border-primary px-4 font-semibold text-primary"
                  onClick={() => void navigator.share({ title: t("share.title"), url }).catch(() => undefined)}>
            {t("share.send")}
          </button>
        )}
      </div>
      <p className="break-all rounded bg-cream p-2 font-mono text-xs" aria-label={t("share.linkLabel")}>{url}</p>
    </section>
  );
}
