import { keepPreviousData, useQuery } from "@tanstack/react-query";

import { runCheck, type CheckRequestItem, type CheckResponse, type PatientContext } from "./api";
import type { Med } from "./medications";
import { runOfflineCheck } from "./offline/check";
import { isNetworkError, loadKnowledge } from "./offline/store";

/** The request items for confirmed medicines (what was picked, never a guess). */
export function checkItems(meds: Med[]): CheckRequestItem[] {
  return meds
    .filter((m) => m.status === "resolved" && m.picked)
    .map((m) => ({
      id: m.id,
      text: m.text,
      selection: { ref: m.picked!.ref, label: m.picked!.label, ingredients: m.picked!.ingredients },
      ...(m.batch.trim() ? { batch: m.batch.trim() } : {}),
    }));
}

/** One cached check per (items, context): the live preview on the Check page and the Results
 *  page share it, so opening the results is instant. Falls back to the offline pack. */
export function useCheck(items: CheckRequestItem[], context: PatientContext, enabled: boolean) {
  return useQuery<CheckResponse>({
    queryKey: ["check", items, context],
    queryFn: async ({ signal }) => {
      try {
        return await runCheck(items, context, signal);
      } catch (e) {
        // No connection: fall back to the offline pack, if one is saved (a partial check).
        const kb = isNetworkError(e) ? await loadKnowledge() : null;
        if (kb) return runOfflineCheck(items, context, kb);
        throw e;
      }
    },
    enabled: enabled && items.length > 0,
    retry: 1,
    networkMode: "always", // the offline pack can answer when the phone reports no network
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}
