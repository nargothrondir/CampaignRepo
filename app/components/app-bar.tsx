"use client";

import { useEffect, useRef, type ReactNode, type CSSProperties } from "react";
import Link from "next/link";
import { BookOpen, HelpCircle, LogOut, Search, Settings2, ShieldCheck } from "lucide-react";
import type { CampaignRole } from "@/lib/types";
import { usePreferences, PreferenceControls } from "./ui-preferences";
import CampaignNav from "./campaign-nav";
import ThemePicker, { useGenre } from "./theme-picker";
import NotificationBell from "./notification-bell";
import RepoRefreshButton from "./repo-refresh-button";
import Logo from "./logo";

export function UiText({ en, ru }: { en: string; ru: string }) {
  return usePreferences().t(en, ru);
}

export function AppBar({ admin, manager, children, search = true }: { search?: boolean; admin?: boolean; manager?: boolean; children?: ReactNode }) {
  const { t, readOnly } = usePreferences();
  const settings = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    function outside(event: PointerEvent) {
      const menu = settings.current;
      if (menu?.open && !menu.contains(event.target as Node)) menu.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return <>
    <a href="#ux-main" className="skip-link">{t("Skip to content", "Перейти к содержимому")}</a>
    <header className="ux-bar">
      <Logo size={30} href="/dashboard" />
      {search && <button className="ux-find" type="button" aria-label={t("Quick search", "Быстрый поиск")}
        onClick={() => window.dispatchEvent(new Event("cr:commands"))}>
        <Search size={17} aria-hidden />
        <span>{t("Find pages and actions", "Поиск страниц и команд")}</span><kbd>Ctrl K</kbd>
      </button>}
      <PreferenceControls />
      {manager && <NotificationBell />}
      <details className="ux-settings" ref={settings} onKeyDown={e => {
        if (e.key === "Escape") {
          e.currentTarget.open = false;
          e.currentTarget.querySelector("summary")?.focus();
        }
      }} onBlur={e => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false;
      }}>
        <summary aria-label={t("Settings", "Настройки")}><Settings2 size={19} aria-hidden /></summary>
        <div className="ux-menu">
          <Link href="/dashboard"><BookOpen size={16} />{t("My campaigns", "Мои кампании")}</Link>
          {admin && <Link href="/admin"><ShieldCheck size={16} />{t("Global Admin", "Управление аккаунтами")}</Link>}
          {children}
          {manager && <RepoRefreshButton />}
          <Link href="/getting-started"><HelpCircle size={16} />{t("Getting started", "С чего начать")}</Link>
          <form action="/api/auth/logout" method="post">
            <button><LogOut size={16} />{readOnly ? t("Sign out on this browser only", "Выйти только в этом браузере") : t("Sign out", "Выйти")}</button>
          </form>
        </div>
      </details>
    </header>
  </>;
}

type FrameProps = {
  id: number;
  name: string;
  role?: CampaignRole;
  preset?: string;
  themeVars?: CSSProperties;
  family?: boolean;
  children: ReactNode;
};

// Each page supplies its own server-resolved role instead of caching it in a persistent layout.
export function CampaignFrame({ id, name, role = "player", preset, themeVars, family, children }: FrameProps) {
  const { appearance } = usePreferences();
  const choice = useGenre();
  const themed = appearance === "campaign";
  const automatic = choice.genre === "auto";
  return <>
    <AppBar manager={role === "owner" || role === "gm"}>
      {themed && <ThemePicker {...choice} />}
    </AppBar>
    <div className="ux-campaign">
      <CampaignNav id={id} name={name} role={role} />
      <div className="ux-content">
        <main id="ux-main" tabIndex={-1} className={family ? "app-shell family-tree-app" : "app-shell"}
          data-theme={themed ? (automatic ? preset : choice.genre) || undefined : undefined}
          style={themed && automatic ? themeVars : undefined}>
          {children}
        </main>
      </div>
    </div>
  </>;
}
