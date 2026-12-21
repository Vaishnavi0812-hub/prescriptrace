import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { NurseHome } from "../components/home/NurseHome";
import { PharmacistHome } from "../components/home/PharmacistHome";
import { StudentHome } from "../components/home/StudentHome";
import { RolePicker } from "../components/RolePicker";
import { useRole, type Role } from "../lib/role";

const HOMES = { pharmacist: PharmacistHome, nurse: NurseHome, student: StudentHome };

/** Pages that are not in this role's navigation bar, so nothing is out of reach. */
const MORE: Record<Role, [string, string][]> = {
  pharmacist: [["/insights", "insights"]],
  nurse: [["/insights", "insights"]],
  student: [["/pack", "pack"]],
};

/** Home: the safety check first, then what each role needs around it (ADR-028, ADR-029). */
export default function HomePage() {
  const { t } = useTranslation();
  const role = useRole();
  const Home = HOMES[role];
  return (
    <div className="space-y-6 py-4">
      <RolePicker />
      <Home />
      <p className="flex flex-wrap items-center gap-x-4 text-sm">
        <span className="text-muted">{t("home.more")}</span>
        {MORE[role].map(([to, key]) => (
          <Link key={to} to={to} className="inline-flex min-h-11 items-center font-medium text-primary underline">
            {t(`nav.${key}`)}
          </Link>
        ))}
      </p>
    </div>
  );
}
