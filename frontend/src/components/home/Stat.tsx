import { Icon, type IconName } from "../Severity";

/** One headline number with its label and an icon (never colour alone). */
export function Stat({ icon, ink, value, label }: { icon: IconName; ink: string; value: number | string; label: string }) {
  return (
    <li className="rounded-xl border border-sand bg-surface p-3">
      <p className={`flex items-center gap-1.5 text-2xl font-bold ${ink}`}>
        <Icon name={icon} className="h-5 w-5 shrink-0" /> {value}
      </p>
      <p className="text-sm text-muted">{label}</p>
    </li>
  );
}
