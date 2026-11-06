import { useTranslation } from "react-i18next";
import { NavLink, useLocation } from "react-router-dom";

import { useLive } from "../lib/live";
import { useSavedChecks } from "../lib/saved";

const ITEMS = [
  { to: "/", key: "check", icon: "M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4", also: ["/results", "/scan", "/pack", "/share"] },
  { to: "/medicine", key: "medicines", icon: "M10.5 20.5l10-10a4.95 4.95 0 10-7-7l-10 10a4.95 4.95 0 107 7zM8.5 8.5l7 7", also: [] },
  { to: "/insights", key: "insights", icon: "M3 3v18h18M7 15l4-4 3 3 5-6", also: [] },
  { to: "/live", key: "live", icon: "M5 12a7 7 0 0114 0M2 12a10 10 0 0120 0M12 12v.01M9 16l3-4 3 4", also: [] },
  { to: "/saved", key: "saved", icon: "M5 3h14a1 1 0 011 1v17l-8-5-8 5V4a1 1 0 011-1z", also: [] },
] as const;

/** Five destinations, always visible; the active one is marked by text weight and a bar, and
 *  announced with aria-current (not by colour alone). */
export function AppNav() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const saved = useSavedChecks().length;
  const live = useLive();
  return (
    <nav aria-label={t("nav.label")} className="print:hidden">
      <ul className="grid grid-cols-5 gap-1 rounded-xl border border-sand bg-surface p-1">
        {ITEMS.map((item) => {
          const active = item.to === "/" ? pathname === "/" || item.also.some((p) => pathname.startsWith(p)) : pathname.startsWith(item.to);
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
