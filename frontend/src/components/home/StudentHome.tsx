import { useTranslation } from "react-i18next";

import { SAMPLE_PATIENT, SAMPLES, type SampleCase } from "../../lib/caseSheet";
import { useMedications } from "../../lib/medications";
import { CheckTool } from "../CheckTool";

/** Student home: turn a prescription from class or the ward into a referenced case study. */
export function StudentHome() {
  const { t } = useTranslation();
  const { clear, addTyped, setContext } = useMedications();
  const load = (s: SampleCase) => {
    clear();
    s.medicines.forEach(addTyped); // looked up like any typed name
    setContext({ ...SAMPLE_PATIENT, ...s.context });
  };
  return (
    <div className="space-y-6">
      <header className="space-y-1">
        <h1 className="text-2xl font-bold">{t("case.title")}</h1>
        <p className="text-sm text-muted">{t("case.intro")}</p>
      </header>
      <section aria-labelledby="samples-h" className="space-y-2 rounded-xl border border-sand bg-surface p-4">
        <h2 id="samples-h" className="font-semibold">{t("case.samples")}</h2>
        <p className="text-sm text-muted">{t("case.samplesHelp")}</p>
        <ul className="grid gap-2">
          {SAMPLES.map((s) => (
            <li key={s.key}>
              <button type="button" onClick={() => load(s)}
                      className="min-h-12 w-full rounded-lg border border-border-strong px-3 py-2 text-left font-medium hover:bg-cream">
                {t(`case.sample.${s.key}`)}
                <span className="block text-sm font-normal text-muted">{s.medicines.join(", ")}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <CheckTool />
    </div>
  );
}
