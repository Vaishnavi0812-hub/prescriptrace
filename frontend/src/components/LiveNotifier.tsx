import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { matchAlert, notificationsOn, setAlertHandler, watchlist } from "../lib/live";
import { useMedications } from "../lib/medications";
import { useSavedChecks } from "../lib/saved";

/** When a live alert matches one of the user's medicines (checked on this device) and the user
 *  turned notifications on, show a system notification. Renders nothing. */
export function LiveNotifier() {
  const { t } = useTranslation();
  const { meds } = useMedications();
  const saved = useSavedChecks();
  useEffect(() => {
    const watched = watchlist(meds, saved);
    setAlertHandler((alert) => {
      const matches = matchAlert(alert, watched);
      if (matches.length === 0 || !notificationsOn()) return;
      const first = matches[0]!;
      new Notification(t("live.notificationTitle"), {
        body: `${first.how === "brand" ? t("live.matchBrand", { name: first.watched.label }) : t("live.matchIngredient", { name: first.watched.label })}\n${alert.product_description}`,
        tag: `alert-${alert.id}`,
      });
    });
    return () => setAlertHandler(null);
  }, [meds, saved, t]);
  return null;
}
