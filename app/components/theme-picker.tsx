"use client";

import { useEffect, useState } from "react";
import { themePresetLabels, themePresetNames, type ThemePreset } from "@/lib/game-pack-branding";
import { usePreferences } from "./ui-preferences";

const storageKey = "cr-theme-pref";
type Choice = "auto" | ThemePreset;

function valid(value: string | null): Choice {
  return themePresetNames.find(key => key === value) ?? "auto";
}

// Keep legacy browser overrides separate from the campaign's saved settings.
export function useGenre() {
  const [genre, update] = useState<Choice>("auto");
  useEffect(() => {
    try { update(valid(localStorage.getItem(storageKey))); } catch { /* Private window. */ }
  }, []);
  function choose(value: string) {
    const next = valid(value);
    update(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Current view only. */ }
  }
  return { genre, choose };
}

export default function ThemePicker({ genre, choose }: ReturnType<typeof useGenre>) {
  const { t } = usePreferences();
  const names: Partial<Record<ThemePreset,string>> = {
    "": "Базовая", fantasy: "Фэнтези", horror: "Мистика", scifi: "Научная фантастика", generic: "Универсальная"
  };
  return (
    <label className="ux-genre">
      {t("Campaign style", "Стиль кампании")}
      <select value={genre} onChange={event => choose(event.target.value)}>
        <option value="auto">{t("Use campaign settings", "Настройки кампании")}</option>
        {themePresetNames.map(key => (
          <option key={key} value={key}>{t(themePresetLabels[key], names[key] ?? themePresetLabels[key].split(" - ")[0])}</option>
        ))}
      </select>
    </label>
  );
}
