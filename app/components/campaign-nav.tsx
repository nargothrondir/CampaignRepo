"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import {
  BookOpen, BookText, CalendarDays, Dices, FolderTree, HeartPulse, LayoutDashboard,
  Map, Network, PanelLeftClose, PanelLeftOpen, PanelsTopLeft, ScrollText, Settings,
  Shield, Swords, Users, Workflow, type LucideIcon
} from "lucide-react";
import { campaignNavigation, sections, type NavKey } from "@/lib/ui-navigation";
import type { CampaignRole } from "@/lib/types";
import { usePreferences } from "./ui-preferences";
import MobileTabBar from "./mobile-tab-bar";

const icons: Record<NavKey, LucideIcon> = {
  wiki: BookOpen, overview: LayoutDashboard, player: Users, graph: Network,
  family: Workflow, maps: Map, sessions: Dices, calendar: CalendarDays, quests: Swords,
  boards: PanelsTopLeft, manuscripts: ScrollText, lexicon: BookText, generate: Shield,
  organize: FolderTree, health: HeartPulse, admin: Settings
};

const storageKey = "cr-sidebar-compact";

export default function CampaignNav({ id, role, name }: { id: number; role: CampaignRole; name: string }) {
  const pathname = usePathname();
  const { locale, t } = usePreferences();
  const [compact, setCompact] = useState(false);
  useEffect(() => {
    try { setCompact(localStorage.getItem(storageKey) === "1"); } catch { /* Storage is optional. */ }
  }, []);

  function toggle() {
    setCompact(!compact);
    try { localStorage.setItem(storageKey, compact ? "0" : "1"); } catch { /* Keep the in-memory setting. */ }
  }

  const links = campaignNavigation(id, role, pathname, locale);
  const toggleLabel = compact ? t("Expand sidebar", "Развернуть меню") : t("Collapse sidebar", "Свернуть меню");
  const Toggle = compact ? PanelLeftOpen : PanelLeftClose;
  const navLabel = t("Campaign navigation", "Навигация по кампании");
  const roleLabel = { owner: t("Owner", "Владелец"), gm: t("GM", "Мастер"), player: t("Player", "Игрок") }[role];

  return (
    <>
      <nav className="ux-rail" aria-label={navLabel} data-compact={compact}>
        <div className="ux-rail-heading">
          {!compact && <div><strong title={name}>{name}</strong><span>{roleLabel}</span></div>}
          <button type="button" onClick={toggle} aria-label={toggleLabel} title={toggleLabel} aria-expanded={!compact}>
            <Toggle size={18} aria-hidden />
          </button>
        </div>
        {links.map(({ key, section, label, href, active }, index) => {
          const Icon = icons[key];
          return (
            <div key={key}>
              {links[index - 1]?.section !== section &&
                <div className="ux-rail-section">{!compact && sections[section][locale]}</div>}
              <Link href={href} prefetch={false} aria-current={active ? "page" : undefined}
                title={compact ? label : undefined} aria-label={label}>
                <Icon size={17} aria-hidden />{!compact && label}
              </Link>
            </div>
          );
        })}
      </nav>
      <MobileTabBar key={pathname} links={links} icons={icons} name={name} />
    </>
  );
}
