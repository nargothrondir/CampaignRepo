"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Ellipsis, LayoutGrid, X, type LucideIcon } from "lucide-react";
import type { NavKey, NavLink } from "@/lib/ui-navigation";
import { usePreferences } from "./ui-preferences";

type Props = { links: NavLink[]; icons: Record<NavKey, LucideIcon>; name: string };

export default function MobileTabBar({ links, icons, name }: Props) {
  const { t } = usePreferences();
  const ref = useRef<HTMLDialogElement>(null);
  const more = links.filter(link => !link.tab);
  const moreLabel = t("More", "Ещё");

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 801px)");
    function closeOnDesktop() { if (desktop.matches) ref.current?.close(); }
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);

  function item({ key, label, active, href, tab }: NavLink) {
    const Icon = icons[key];
    return (
      <Link key={key} href={href} prefetch={false} aria-current={active ? "page" : undefined}
        onClick={() => ref.current?.close()}>
        <Icon size={20} aria-hidden />
        {tab && key === "player" ? t("Portal", "Портал") : label}
      </Link>
    );
  }

  return (
    <nav className="ux-tabs" aria-label={t("Campaign navigation", "Навигация по кампании")}>
      <Link href="/dashboard" prefetch={false}><LayoutGrid size={20} aria-hidden />{t("Campaigns", "Кампании")}</Link>
      {links.filter(link => link.tab).map(item)}
      {more.length > 0 && (
        <>
          <button type="button" aria-haspopup="dialog" data-active={more.some(link => link.active)}
            onClick={() => ref.current?.showModal()}>
            <Ellipsis size={20} aria-hidden />{moreLabel}
          </button>
          <dialog className="ux-more" ref={ref} aria-label={name}
            onClick={e => { if (e.target === e.currentTarget) ref.current?.close(); }}>
            <div>
              <div className="ux-more-title">
                <strong>{name}</strong>
                <button type="button" onClick={() => ref.current?.close()} aria-label={t("Close", "Закрыть")}>
                  <X size={18} aria-hidden />
                </button>
              </div>
              {more.map(item)}
            </div>
          </dialog>
        </>
      )}
    </nav>
  );
}
