import { useTranslation } from "react-i18next";

import { ROLES, setRole, useRole } from "../lib/role";

/** Who is using the app. Same checks for everyone; only the extra help differs. */
export function RolePicker() {
  const { t } = useTranslation();
  const role = useRole();
  return (
    <div role="group" aria-label={t("role.label")}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted" aria-hidden="true">{t("role.label")}</span>
        {ROLES.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={role === r}
            onClick={() => setRole(r)}
            className={`min-h-11 rounded-full border px-3 text-sm ${
              role === r ? "border-primary bg-primary font-semibold text-white" : "border-border-strong bg-surface"
            }`}
          >
            {t(`role.${r}`)}
          </button>
        ))}
      </div>
      <p className="mt-1 text-sm text-muted">{t(`role.help.${role}`)}</p>
    </div>
  );
}
