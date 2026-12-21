import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router-dom";

import { useLive } from "../lib/live";
import { useRole, type Role } from "../lib/role";
import { useSavedChecks } from "../lib/saved";

const ITEMS = [
  { to: "/", key: "home", icon: "M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6h-6v6H4a1 1 0 01-1-1z", also: ["/check", "/results", "/scan", "/share"] },
  { to: "/medicine", key: "medicines", icon: "M10.5 20.5l10-10a4.95 4.95 0 10-7-7l-10 10a4.95 4.95 0 107 7zM8.5 8.5l7 7", also: [] },
  { to: "/insights", key: "insights", icon: "M3 3v18h18M7 15l4-4 3 3 5-6", also: [] },
  { to: "/live", key: "live", icon: "M5 12a7 7 0 0114 0M2 12a10 10 0 0120 0M12 12v.01M9 16l3-4 3 4", also: [] },
  { to: "/pack", key: "pack", icon: "M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2M8 8v8M12 8v8M16 8v8", also: [] },
  { to: "/saved", key: "saved", icon: "M5 3h14a1 1 0 011 1v17l-8-5-8 5V4a1 1 0 011-1z", also: [] },
] as const;
type Key = (typeof ITEMS)[number]["key"];

/** The five pages each role uses most; the rest are linked from their home screen. */
const FOR_ROLE: Record<Role, Key[]> = {
  pharmacist: ["home", "pack", "medicines", "live", "saved"],
  nurse: ["home", "medicines", "pack", "live", "saved"],
  student: ["home", "medicines", "insights", "live", "saved"],
};

/** Five destinations, always visible; the active one is marked by text weight and a bar, and
 *  announced with aria-current (not by colour alone). */
export function AppNav() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const role = useRole();
  const saved = useSavedChecks().length;
  const live = useLive();
  return (
    <nav aria-label={t("nav.label")} className="print:hidden">
      <ul className="grid grid-cols-5 gap-1 rounded-xl border border-sand bg-surface p-1">
        {FOR_ROLE[role].map((key) => {
          const item = ITEMS.find((i) => i.key === key)!;
          const active = (item.to === "/" ? pathname === "/" : pathname.startsWith(item.to)) || item.also.some((p) => pathname.startsWith(p));
          return (
            <li key={item.key}>
              <NavLink
                to={item.to}
                aria-current={active ? "page" : undefined}
                className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg px-1 text-xs ${
                  active ? "bg-primary/10 font-bold text-primary" : "text-espresso hover:bg-cream"
                }`}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d={item.icon} />
                </svg>
                <span>{t(`nav.${item.key}`)}</span>
                {item.key === "saved" && saved > 0 && (
                  <span className="absolute right-1 top-1 rounded-full bg-primary px-1.5 text-[10px] font-semibold text-white">
                    {saved}
                    <span className="sr-only"> {t("nav.savedCount", { count: saved })}</span>
                  </span>
                )}
                {active && <span className="absolute bottom-0 h-0.5 w-8 rounded bg-primary" aria-hidden="true" />}
                {item.key === "live" && (
                  <span
                    className={`absolute right-2 top-1.5 h-2 w-2 rounded-full ${live.connection === "live" ? "bg-primary" : "bg-sev-moderate"}`}
                    aria-hidden="true"
                  />
                )}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
