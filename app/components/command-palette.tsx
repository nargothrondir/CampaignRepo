"use client";

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Search, X } from "lucide-react";
import { campaignIdFromPath } from "@/lib/repo-refresh";
import { campaignNavigation } from "@/lib/ui-navigation";
import type { CampaignRole } from "@/lib/types";
import { useRepoRefresh } from "./use-repo-refresh";
import { usePreferences } from "./ui-preferences";

type Campaign = { id: number; name: string; role: CampaignRole };
type SearchResult = { campaignId: number; slug: string; title: string; category: string; visibility: string };
type Media = { name: string; alt?: string };
type Item = { group: string; label: string; hint?: string; href: string };

export default function CommandPalette() {
  const pathname = usePathname();
  if (!/^\/(?:dashboard|admin|campaigns)(?:\/|$)/.test(pathname)) return null;
  return <Commands key={pathname} pathname={pathname} />;
}

function Commands({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function toggle() { setOpen(value => !value); }
    function close() { setOpen(false); }
    function shortcut(e: globalThis.KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && (e.code === "KeyK" || e.key.toLowerCase() === "k")) {
        if (document.querySelector('.focus-surface[data-expanded="true"]')) return;
        e.preventDefault();
        if (!e.repeat) toggle();
      }
    }
    window.addEventListener("keydown", shortcut);
    window.addEventListener("cr:commands", toggle);
    window.addEventListener("pagehide", close);
    document.addEventListener("visibilitychange", close);
    return () => {
      window.removeEventListener("keydown", shortcut);
      window.removeEventListener("cr:commands", toggle);
      window.removeEventListener("pagehide", close);
      document.removeEventListener("visibilitychange", close);
    };
  }, []);
  // Unmount all search state on close. A later session must request its own data.
  return open ? <Palette pathname={pathname} close={() => setOpen(false)} /> : null;
}

async function load<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error();
  return response.json();
}

function Palette({ pathname, close }: { pathname: string; close: () => void }) {
  const router = useRouter();
  const { t, locale } = usePreferences();
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [campaigns, setCampaigns] = useState<Campaign[]>();
  const [results, setResults] = useState<SearchResult[]>([]);
  const [media, setMedia] = useState<Media[]>([]);
  const [active, setActive] = useState(0);
  const [error, setError] = useState(false);
  const [searching, setSearching] = useState(false);
  const [revision, setRevision] = useState(0);
  const currentId = campaignIdFromPath(pathname);

  useRepoRefresh(currentId, () => {
    setCampaigns(undefined);
    setResults([]);
    setMedia([]);
    setRevision(n => n + 1);
  });

  useLayoutEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    load<{ campaigns: Campaign[] }>("/api/campaigns", signal)
      .then(({ campaigns }) => {
        if (signal.aborted) return;
        setCampaigns(campaigns);
        const current = campaigns.find(c => c.id === currentId);
        if (current && (current.role === "gm" || current.role === "owner")) {
          return load<{ media: Media[] }>(`/api/campaigns/${current.id}/media`, signal)
            .then(data => { if (!signal.aborted) setMedia(data.media); });
        }
      })
      .catch(() => { if (!signal.aborted) { setCampaigns(previous => previous ?? []); setError(true); } });
    return () => controller.abort();
  }, [currentId, revision]);

  const q = query.trim();
  useEffect(() => {
    if (!q || !campaigns?.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      load<{ results: SearchResult[] }>(`/api/search?q=${encodeURIComponent(q)}`, signal)
        .then(data => { if (!signal.aborted) setResults(data.results); })
        .catch(() => { if (!signal.aborted) setError(true); })
        .finally(() => { if (!signal.aborted) setSearching(false); });
    }, 150);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [q, campaigns]);

  const go = t("Go to", "Перейти");
  const items: Item[] = [{ group: go, label: t("Dashboard", "Кампании"), href: "/dashboard" }];
  const homes: Item[] = [];
  for (const c of campaigns ?? []) {
    const links = campaignNavigation(c.id, c.role, pathname, locale);
    if (c.id === currentId) {
      for (const link of links) items.push({ group: go, label: link.label, href: link.href });
    }
    if (links.length) {
      const hint = { owner: t("Owner", "Владелец"), gm: t("GM", "Мастер"), player: t("Player", "Игрок") }[c.role];
      homes.push({ group: t("Campaign", "Кампания"), label: c.name, href: links[0].href, hint });
    }
  }
  items.push(...homes);
  const matches = (value?: string) => value?.toLowerCase().includes(q.toLowerCase());
  const filtered = items.filter(item => matches(item.label));
  const mediaGroup = t("Media", "Медиа");
  for (const row of results) {
    const c = campaigns?.find(c => c.id === row.campaignId);
    if (!c || (c.role !== "owner" && c.role !== "gm" && c.role !== "player")) continue;
    const isMedia = row.category === "media";
    if (c.role === "player" && (isMedia || row.visibility !== "players")) continue;
    filtered.push({
      group: isMedia ? mediaGroup : t("Page", "Страница"), label: row.title,
      hint: row.visibility === "gm" ? `${c.name} · ${t("GM", "Мастер")}` : c.name,
      href: `/campaigns/${c.id}` + (isMedia ? "?tab=media" : `/pages/${encodeURIComponent(row.slug)}`)
    });
  }
  if (q) {
    for (const m of media.filter(m => matches(m.name) || matches(m.alt)).slice(0, 10)) {
      filtered.push({ group: mediaGroup, label: m.alt || m.name, hint: m.name, href: `/campaigns/${currentId}?tab=media` });
    }
  }

  const selected = Math.min(active, filtered.length - 1);
  useEffect(() => {
    dialog.current?.querySelector(".cmdk-item.active")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  function navigate(item: Item) {
    close();
    router.push(item.href);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing || !filtered.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setActive((selected + (e.key === "ArrowDown" ? 1 : -1) + filtered.length) % filtered.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      navigate(filtered[selected]);
    }
  }

  const label = t("Search pages, campaigns and actions", "Поиск страниц, кампаний и действий");
  return (
    <dialog ref={dialog} className="cmdk" aria-label={label} onCancel={close}
      onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="ux-search-row">
        <Search size={18} aria-hidden />
        <input className="cmdk-input" role="combobox" aria-label={label} placeholder={t("Find a page or action", "Найти страницу или команду")}
          aria-expanded="true" aria-controls="cr-results" aria-autocomplete="list"
          aria-activedescendant={selected >= 0 ? `cr-option-${selected}` : undefined}
          value={query} onKeyDown={onKeyDown} onChange={e => {
            const next = e.target.value;
            setQuery(next);
            if (q !== next.trim()) {
              setActive(0);
              setResults([]);
              setSearching(!!next.trim());
              setError(false);
            }
          }} />
        <button type="button" onClick={close} aria-label={t("Close", "Закрыть")}><X size={18} aria-hidden /></button>
      </div>
      <div role="status">
        {error ? <div className="cmdk-empty">{t("Some results are unavailable", "Часть результатов недоступна")}</div>
          : !campaigns || (searching && campaigns.length > 0)
            ? <div className="cmdk-empty">{t("Searching…", "Поиск…")}</div>
            : !filtered.length && <div className="cmdk-empty">{t("No matches", "Ничего не найдено")}</div>}
      </div>
      <div id="cr-results" className="cmdk-list" role="listbox" aria-label={t("Results", "Результаты")}>
        {filtered.map((item, index) => (
          <button key={index} id={`cr-option-${index}`} role="option" aria-selected={selected === index}
            tabIndex={-1} type="button" className={`cmdk-item${index === selected ? " active" : ""}`}
            onMouseMove={() => setActive(index)} onClick={() => navigate(item)}>
            <span className="cmdk-group">{item.group}</span>
            <span className="cmdk-label">{item.label}</span>
            {item.hint && <span className="cmdk-hint">{item.hint}</span>}
          </button>
        ))}
      </div>
      <div className="cmdk-footer">
        <span><kbd>↑</kbd><kbd>↓</kbd> {t("navigate", "выбор")}</span>
        <span><kbd>↵</kbd> {t("open", "открыть")}</span>
        <span><kbd>esc</kbd> {t("close", "закрыть")}</span>
      </div>
    </dialog>
  );
}
