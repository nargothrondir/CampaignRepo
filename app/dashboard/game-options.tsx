import { usePreferences } from "@/app/components/ui-preferences";
import { gameTypeGroups } from "@/lib/templates";

// System names double as template pack keys and must not change with locale.
export function GameOptions() {
  const { t } = usePreferences();
  const labels: Record<string, string> = {
    Fantasy: "Фэнтези",
    Modern: "Современность",
    "Sci-Fi": "Научная фантастика",
    Generic: "Универсальные системы"
  };
  return gameTypeGroups.map(({ label, types }) => (
    <optgroup key={label} label={t(label, labels[label] ?? label)}>
      {types.map(type => <option key={type} value={type}>{type}</option>)}
    </optgroup>
  ));
}
