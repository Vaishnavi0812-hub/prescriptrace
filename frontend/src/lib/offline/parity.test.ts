import { describe, expect, it } from "vitest";

import { checkOffline, type OfflineMedicine, type OfflineResult } from "./engine";
import { decodePack, type OfflinePack } from "./pack";
import { buildOfflinePatient, type RequestContext } from "./patient";
import type { PatientSummary } from "../api";

/**
 * Optional real-data parity check. Generate the file first with
 * `docker compose run --rm backend python scripts/offline_parity.py` (it needs the loaded
 * database, so this is skipped in CI).
 */
interface ParityData {
  pack: OfflinePack;
  cases: { medicines: OfflineMedicine[]; context: RequestContext; summary: PatientSummary; expected: OfflineResult }[];
}
const files = import.meta.glob<ParityData>("../../../../data/cache/offline_parity.json", {
  eager: true,
  import: "default",
});
const data = Object.values(files)[0];

describe.skipIf(!data)("offline engine on real data", () => {
  it("matches the Python engine on every generated case", () => {
    const kb = decodePack(data!.pack);
    const run = (c: ParityData["cases"][number]) => {
      const { patient, summary } = buildOfflinePatient(c.context, data!.pack.patient!);
      return { summary, result: checkOffline(c.medicines, kb, patient) };
    };
    const want = (c: ParityData["cases"][number]) => ({ summary: c.summary, result: c.expected });
    const mismatched = data!.cases.filter((c) => JSON.stringify(run(c)) !== JSON.stringify(want(c)));
    if (mismatched[0]) expect(run(mismatched[0])).toEqual(want(mismatched[0]));
    expect(mismatched.length).toBe(0);
  });
});
