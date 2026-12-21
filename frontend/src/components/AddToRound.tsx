import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useMedications } from "../lib/medications";
import { MAX_PATIENTS, putPatient, useRound } from "../lib/round";

/** On the results screen, for nurses: put this checked patient on the medicine round. */
export function AddToRound() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { meds, context, clear } = useMedications();
  const { patients, editing } = useRound();
  const [full, setFull] = useState(false);
  const current = patients.find((p) => p.id === editing);
  return (
    <div>
      <button
        type="button"
        onClick={() => {
          if (putPatient(meds, context) === null) return setFull(true);
          clear(); // ready for the next patient
          navigate("/");
        }}
        className="min-h-14 w-full rounded-xl bg-primary px-4 text-lg font-semibold text-white hover:bg-primary-hover"
      >
        {current ? t("round.update", { number: current.number }) : t("round.add")}
      </button>
      {full && <p role="alert" className="mt-1 text-sm font-medium">{t("round.full", { max: MAX_PATIENTS })}</p>}
    </div>
  );
}
