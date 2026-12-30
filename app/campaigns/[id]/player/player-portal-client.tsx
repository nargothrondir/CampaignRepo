"use client";

import Dossier, { BoardLink, isPerson, Portrait } from "@/app/components/dossier";
import { pagePortrait } from "@/lib/portrait";
import ArticleContent from "@/app/components/article-content";

import { renderArticle } from "@/lib/article";

import { useRepoRefresh } from "@/app/components/use-repo-refresh";

import { usePreferences } from "@/app/components/ui-preferences";
import { categoryLabel } from "@/lib/ui-category";
import { MouseEvent, useCallback, useEffect, useMemo, useState } from "react";
import type { Campaign, WikiPage } from "@/lib/types";
import type { IncludeResolver, MediaPathResolver, WikiLinkResolver } from "@/lib/markdown";
import { buildAliasMap, resolveLinkTarget } from "@/lib/links";

type PlayerQuest = {
  slug: string;
  frontmatter: { title: string; status: string; arc?: string; reward?: string; objectives: { text: string; done: boolean }[] };
  description: string;
};

export default function PlayerPortalClient({ campaign, categories }: { campaign: Campaign; categories: { id: string; label: string }[] }) {
  const { t, locale } = usePreferences();
  const [pagesStatus, setPagesStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [tab, setTab] = useState<"lore" | "quests">("lore");
  const [pages, setPages] = useState<WikiPage[]>([]);
  const [selectedSlug, setSelectedSlug] = useState("");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const [quests, setQuests] = useState<PlayerQuest[]>([]);
  const [questsStatus, setQuestsStatus] = useState<"idle" | "loading" | "loaded" | "error">("idle");
  const [articleError, setArticleError] = useState(false);

  const loadPages = useCallback(async () => {
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}/pages?mode=player`, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load pages.");
      const data = await response.json();
      if (!Array.isArray(data.pages)) throw new Error("Invalid page list.");
      const safePages: WikiPage[] = data.pages;
      let hashSlug = "";
      try { hashSlug = decodeURIComponent(window.location.hash.slice(1)); } catch { /* Ignore malformed links. */ }
      setPages(safePages);
      setSelectedSlug(current => safePages.find(page => page.slug === (current || hashSlug))?.slug || safePages[0]?.slug || "");
      setPagesStatus("loaded");
    } catch (error) {
      setPages([]);
      setPagesStatus("error");
      throw error;
    }
  }, [campaign.id]);

  const loadArticle = useCallback(async (slug: string) => {
    setArticleError(false);
    if (!slug) return;
    const response = await fetch(`/api/campaigns/${campaign.id}/pages/${encodeURIComponent(slug)}?mode=player`, { cache: "no-store" });
    if (!response.ok) {
      if (response.status === 403 || response.status === 404) setPages((current) => current.filter((page) => page.slug !== slug));
      else throw new Error("Could not load article.");
      return;
    }
    const data = await response.json();
    if (data.page) setPages((current) => current.map((page) => page.slug === slug ? data.page : page));
  }, [campaign.id]);

  async function loadQuests() {
    setQuestsStatus("loading");
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}/quests?mode=player`, { cache: "no-store" });
      if (!response.ok) throw new Error("Could not load quests.");
      const data = await response.json();
      if (!Array.isArray(data.quests)) throw new Error("Invalid quest list.");
      setQuests(data.quests);
      setQuestsStatus("loaded");
    } catch (error) {
      setQuests([]);
      setQuestsStatus("error");
      throw error;
    }
  }

  useRepoRefresh(campaign.id, async () => {
    await Promise.all([loadPages(), questsStatus === "loaded" ? loadQuests() : null]);
    await loadArticle(selectedSlug);
  });

  useEffect(() => { void loadPages().catch(() => { /* The list displays its own load error. */ }); }, [loadPages]);
  useEffect(() => {
    loadArticle(selectedSlug).catch(() => setArticleError(true));
  }, [loadArticle, selectedSlug]);

  const categoryLabels = useMemo(() => new Map(categories.map(({ id, label }) => [id, categoryLabel(id, locale, label)])), [categories, locale]);
  const filteredPages = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return pages;
    return pages.filter((page) => {
      const haystack = [
        page.frontmatter.name,
        page.frontmatter.summary,
        page.frontmatter.category,
        categoryLabels.get(page.frontmatter.category),
        ...(page.frontmatter.tags || []),
        ...(page.frontmatter.aliases || [])
      ].join(" ").toLowerCase();
      return haystack.includes(needle);
    });
  }, [pages, query, categoryLabels]);

  const selectedPage = pages.find((page) => page.slug === selectedSlug) || filteredPages[0] || pages[0];

  const resolveLink = useMemo<WikiLinkResolver>(() => {
    const aliasMap = buildAliasMap(
      pages.map((page) => ({ slug: page.slug, name: page.frontmatter.name, aliases: page.frontmatter.aliases || [] }))
    );
    const knownSlugs = new Set(pages.map((page) => page.slug));
    return (target: string) => {
      const { slug, missing } = resolveLinkTarget(aliasMap, knownSlugs, target);
      return { href: `#${slug}`, missing };
    };
  }, [pages]);

  const resolveMedia = useMemo<MediaPathResolver>(
    () => (path: string) => `/campaign-media/${campaign.id}/${path.split("/").map(encodeURIComponent).join("/")}`,
    [campaign.id]
  );

  const resolveInclude = useMemo<IncludeResolver>(() => {
    const bySlug = new Map(pages.map((p) => [p.slug, p]));
    const aliasMap = buildAliasMap(pages.map((p) => ({ slug: p.slug, name: p.frontmatter.name, aliases: p.frontmatter.aliases || [] })));
    return (target: string) => {
      const resolved = aliasMap.get(target.trim().toLowerCase());
      const page = resolved ? bySlug.get(resolved) : undefined;
      return page ? page.content : null;
    };
  }, [pages]);

  const preview = useMemo(() => selectedPage ? renderArticle(selectedPage.content || "", selectedPage.frontmatter, "handout", resolveLink, resolveMedia, resolveInclude, undefined,
    isPerson(selectedPage) ? { portrait: pagePortrait(campaign.id, selectedPage) } : undefined) : "", [campaign.id, selectedPage, resolveLink, resolveMedia, resolveInclude]);

  const onPreviewClick = useCallback(
    (event: MouseEvent<HTMLDivElement>) => {
      const anchor = (event.target as HTMLElement).closest("a.wiki-link");
      if (!anchor) return;
      event.preventDefault();
      if (anchor.getAttribute("data-missing") === "true") return;
      const slug = (anchor.getAttribute("href") || "").replace(/^#/, "");
      if (pages.some((page) => page.slug === slug)) {
        setSelectedSlug(slug);
        window.history.replaceState(null, "", `#${slug}`);
      }
    },
    [pages]
  );

  function switchTab(next: "lore" | "quests") {
    setTab(next);
    if (next === "quests" && (questsStatus === "idle" || questsStatus === "error")) {
      void loadQuests().catch(() => { /* The list displays its own load error. */ });
    }
  }

  async function copyHandoutLink() {
    if (!selectedPage) return;
    window.history.replaceState(null, "", `#${selectedPage.slug}`);
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/campaigns/${campaign.id}/player#${encodeURIComponent(selectedPage.slug)}`);
      setMessage(t("Copied player portal link.", "Ссылка на портал игрока скопирована."));
    } catch {
      setMessage(t("Copy the link from the address bar.", "Скопируйте ссылку из адресной строки."));
    }
  }

  const questStatus: Record<string, string> = {
    active: t("Active", "В работе"),
    hook: t("Hook", "Зацепка"),
    completed: t("Completed", "Выполнено"),
    failed: t("Failed", "Провалено")
  };
  const activeQuests = quests.filter((q) => q.frontmatter.status === "active" || q.frontmatter.status === "hook");
  const doneQuests = quests.filter((q) => q.frontmatter.status === "completed" || q.frontmatter.status === "failed");

  return (
    <section className="player-portal">
      <div className="tab-row player-tab-row">
        <button type="button" className={tab === "lore" ? "tab-btn active" : "tab-btn"} aria-pressed={tab === "lore"} onClick={() => switchTab("lore")}>{t("Lore", "Знания о мире")}</button>
        <button type="button" className={tab === "quests" ? "tab-btn active" : "tab-btn"} aria-pressed={tab === "quests"} onClick={() => switchTab("quests")}>{t("Quests", "Задания")}</button>
      </div>

      {tab === "lore" && (
        <>
          <aside className="player-library">
            <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" aria-label={t("Search player lore", "Поиск по материалам")} placeholder={t("Search player lore", "Поиск по материалам")} />
            <div className="nav-group">
              <h3>{t("Player Pages", "Страницы игрока")}</h3>
              {filteredPages.map((page) => (
                <button
                  type="button"
                  key={page.slug}
                  aria-current={page.slug === selectedPage?.slug ? "page" : undefined}
                  className={page.slug === selectedPage?.slug ? "nav-link active" : "nav-link"}
                  onClick={() => {
                    setSelectedSlug(page.slug);
                    window.history.replaceState(null, "", `#${page.slug}`);
                  }}
                >
                  {isPerson(page) && <Portrait campaignId={campaign.id} page={page} small />}
                  <strong>{page.frontmatter.name}</strong>
                  <span>{categoryLabels.get(page.frontmatter.category) || categoryLabel(page.frontmatter.category, locale)}</span>
                </button>
              ))}
              {pages.length > 0 && !filteredPages.length && <p className="muted">{t("No approved player-visible pages match.", "Ничего не найдено.")}</p>}
            </div>
          </aside>

          <article className="player-reader preview page-reader">
            {selectedPage ? (
              <>
                <div className="player-reader-actions">
                  <button type="button" className="secondary" onClick={copyHandoutLink}>{t("Copy Link", "Скопировать ссылку")}</button>
                </div>
                {articleError && <p role="alert">{t("Could not load article.", "Не удалось загрузить страницу.")}</p>}
                {isPerson(selectedPage) ? (
                  <Dossier campaignId={campaign.id} page={selectedPage}>
                    <ArticleContent html={preview} onClick={onPreviewClick} />
                  </Dossier>
                ) : (
                  <>
                    <BoardLink campaignId={campaign.id} slug={selectedPage.slug} />
                    <ArticleContent html={preview} onClick={onPreviewClick} />
                  </>
                )}
              </>
            ) : (
              <p role="status" className="muted">
                {pagesStatus === "loading" ? t("Loading pages…", "Загрузка страниц…")
                  : pagesStatus === "error" ? t("Could not load pages.", "Не удалось загрузить страницы.")
                  : t("No approved player-visible pages yet.", "Мастер пока не открыл вам ни одной страницы.")}
              </p>
            )}
          </article>
        </>
      )}

      {tab === "quests" && (
        <div className="player-quests">
          {questsStatus === "error" && <p role="alert">{t("Could not load quests.", "Не удалось загрузить задания.")} <button type="button" onClick={() => switchTab("quests")}>{t("Retry", "Повторить")}</button></p>}
          {questsStatus === "loading" && <p className="muted">{t("Loading quests…", "Загрузка заданий…")}</p>}
          {questsStatus === "loaded" && quests.length === 0 && <p className="muted">{t("No player-visible quests yet.", "Доступных заданий пока нет.")}</p>}
          {activeQuests.length > 0 && (
            <section className="player-quest-group">
              <h3>{t("Active & Hooks", "Текущие задания и зацепки")}</h3>
              {activeQuests.map((q) => {
                const done = q.frontmatter.objectives.filter((o) => o.done).length;
                const total = q.frontmatter.objectives.length;
                return (
                  <article className="player-quest-card" key={q.slug}>
                    <h4>{q.frontmatter.title}</h4>
                    <div className="player-quest-meta">
                      {q.frontmatter.arc && <span className="badge">{q.frontmatter.arc}</span>}
                      <span className={`badge badge-${q.frontmatter.status}`}>{questStatus[q.frontmatter.status]}</span>
                      {q.frontmatter.reward && <span className="badge">{t("Reward", "Награда")}: {q.frontmatter.reward}</span>}
                    </div>
                    {total > 0 && (
                      <div className="player-quest-objectives">
                        <div className="player-quest-progress">
                          <div className="player-quest-bar" style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
                        </div>
                        <span className="player-quest-obj-count">{t("Objectives", "Цели")}: {done}/{total}</span>
                        <ul className="player-quest-obj-list">
                          {q.frontmatter.objectives.map((o, i) => (
                            <li key={i} className={o.done ? "obj-done" : ""}>{o.text}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                    {q.description.trim() && <p className="player-quest-desc">{q.description.trim().slice(0, 300)}{q.description.length > 300 ? "…" : ""}</p>}
                  </article>
                );
              })}
            </section>
          )}
          {doneQuests.length > 0 && (
            <section className="player-quest-group player-quest-group-done">
              <h3>{t("Completed / Failed", "Завершённые и проваленные")}</h3>
              {doneQuests.map((q) => (
                <article className="player-quest-card player-quest-card-done" key={q.slug}>
                  <h4>{q.frontmatter.title}</h4>
                  <div className="player-quest-meta">
                    {q.frontmatter.arc && <span className="badge">{q.frontmatter.arc}</span>}
                    <span className={`badge badge-${q.frontmatter.status}`}>{questStatus[q.frontmatter.status]}</span>
                  </div>
                </article>
              ))}
            </section>
          )}
        </div>
      )}

      {message && <p className="toast" role="status">{message}</p>}
    </section>
  );
}
