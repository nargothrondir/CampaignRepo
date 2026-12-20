"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Languages, Monitor, Moon, Palette, Sun } from "lucide-react";
import {
  appearanceCookie, localeCookie, resolveAppearance, resolveLocale, translate,
  type Appearance, type Locale, type UiPreferences
} from "@/lib/ui-locale";

type UiContext = UiPreferences & {
  readOnly: boolean;
  readOnlyFailure: string;
  setLocale: (value: Locale) => void;
  setAppearance: (value: Appearance) => void;
  t: (en: string, ru: string) => string;
};

const Preferences = createContext<UiContext | null>(null);

function remember(name: string, value: Locale | Appearance) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  try {
    document.cookie = `${name}=${value}; Max-Age=31536000; Path=/; SameSite=Lax${secure}`;
  } catch {
    // A browser blocking cookies can still use the preference on this page.
  }
}

export function UiProvider({ children, readOnly = false, ...initial }: UiPreferences & { children: ReactNode, readOnly?: boolean }) {
  const router = useRouter();
  const [locale, updateLocale] = useState(initial.locale);
  const [appearance, updateAppearance] = useState(initial.appearance);

  const value = useMemo<UiContext>(() => ({
    locale,
    appearance,
    readOnly,
    readOnlyFailure: translate(locale,
      "Read-only maintenance. Changes were not saved. Keep this tab open and try again later.",
      "Только чтение. Изменения не сохранены. Оставьте вкладку открытой и повторите попытку позже."),
    t: (en, ru) => translate(locale, en, ru),
    setLocale(next) {
      if (next === locale) return;
      remember(localeCookie, next);
      document.documentElement.lang = next;
      updateLocale(next);
      // Refresh server-rendered labels in place, preserving the editor's local state.
      router.refresh();
    },
    setAppearance(next) {
      remember(appearanceCookie, next);
      document.documentElement.dataset.appearance = next;
      updateAppearance(next);
    }
  }), [locale, appearance, readOnly, router]);

  return <Preferences.Provider value={value}><MaintenanceBanner />{children}</Preferences.Provider>;
}

export function usePreferences() {
  const value = useContext(Preferences);
  if (!value) throw new Error("Missing UiProvider");
  return value;
}

export function maintenanceWriteRejected(response: Response) {
  return response.status === 503 && response.headers.get("X-CampaignRepo-Read-Only") === "1";
}

export function MaintenanceBanner() {
  const { readOnly, t } = usePreferences();
  return readOnly ? <div className="maintenance-banner" role="status">
    {t("Read-only maintenance. Changes cannot be saved.", "Технические работы. Доступно только чтение.")}
  </div> : null;
}

export function PreferenceControls() {
  const { locale, appearance, setLocale, setAppearance, t } = usePreferences();
  const Icon = { system: Monitor, light: Sun, dark: Moon, campaign: Palette }[appearance];

  return (
    <div className="ux-preferences">
      <label>
        <Languages size={16} aria-hidden="true" />
        <select aria-label={t("Language", "Язык")} value={locale} onChange={e => setLocale(resolveLocale(e.target.value))}>
          <option value="en" lang="en">EN</option>
          <option value="ru" lang="ru">RU</option>
        </select>
      </label>
      <label>
        <Icon size={16} aria-hidden="true" />
        <select aria-label={t("Appearance", "Оформление")} value={appearance} onChange={e => setAppearance(resolveAppearance(e.target.value))}>
          <option value="system">{t("System", "Системная")}</option>
          <option value="light">{t("Light", "Светлая")}</option>
          <option value="dark">{t("Dark", "Тёмная")}</option>
          <option value="campaign">{t("Campaign", "По кампании")}</option>
        </select>
      </label>
    </div>
  );
}
