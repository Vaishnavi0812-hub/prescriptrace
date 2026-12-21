import { useEffect } from "react";
import { useTranslation } from "react-i18next";

import { matchAlert, notificationsOn, setAlertHandler, watchlist } from "../lib/live";
import { useMedications } from "../lib/medications";
import { useSavedChecks } from "../lib/saved";
import { stockAsMeds, useStock } from "../lib/stock";

/** When a live alert matches one of the user's medicines (checked on this device) and the user
 *  turned notifications on, show a system notification. Renders nothing. */
export function LiveNotifier() {
  const { t } = useTranslation();
  const { meds } = useMedications();
  const saved = useSavedChecks();
  const stock = useStock();
  useEffect(() => {
    const watched = watchlist([...meds, ...stockAsMeds(stock)], saved);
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
  }, [meds, saved, stock, t]);
  return null;
}
