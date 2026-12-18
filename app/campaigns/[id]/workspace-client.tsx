"use client";

import { useRepoRefresh } from "@/app/components/use-repo-refresh";
import { usePreferences } from "@/app/components/ui-preferences";
import { categoryLabel } from "@/lib/ui-category";
import { formatCount } from "@/lib/ui-locale";
import MaintenanceMenu from "@/app/components/maintenance-menu";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import type { Campaign, CampaignGraphEdge, CampaignGraphNode, CampaignMedia, CampaignTimelineItem, WikiPage, WikiTemplate } from "@/lib/types";
import { gameTypeGroups, gameTypes, campaignDataBody } from "@/lib/templates";
import { defaultAccent, defaultAccent2, themeFontNames, type CampaignTheme } from "@/lib/theme";
import { themePresetForGame, themePresetLabels, themePresetNames } from "@/lib/game-pack-branding";

type RepoValidationCheck = {
  label: string;
  path: string;
  ok: boolean;
  status: "ok" | "missing" | "wrong-type" | "error";
  expectedType?: string;
  actualType?: string;
  error?: string;
};

type RepoValidation = {
  ok: boolean;
  checks: RepoValidationCheck[];
};

function publicLinkInput(value: string) {
  return value
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90)
    .toLowerCase();
}

function categoryIdInput(value: string) {
  return value
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40)
    .toLowerCase();
}

function pageLookupKey(value: string) {
  return value
    .normalize("NFC").trim()
    .replace(/['"]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

// Reserved slug for the pinned "Campaign" home page, kept out of the category tree.
const CAMPAIGN_PAGE_SLUG = "campaign";

export default function CampaignClient({ campaign, categories }: { campaign: Campaign; categories: { id: string; label: string }[] }) {
  const { t, locale } = usePreferences();
  const canManage = campaign.role === "owner" || campaign.role === "gm";
  const [pagesStatus, setPagesStatus] = useState<"loading" | "loaded" | "error">("loading");
  const [campaignCategories, setCampaignCategories] = useState(categories);
  const [pages, setPages] = useState<WikiPage[]>([]);
  const [mutedTags, setMutedTags] = useState<string[]>([]);
  const [showMuted, setShowMuted] = useState(false);
  const [templates, setTemplates] = useState<WikiTemplate[]>([]);
  const [media, setMedia] = useState<CampaignMedia[]>([]);
  const [graph, setGraph] = useState<{ nodes: CampaignGraphNode[]; edges: CampaignGraphEdge[]; timeline: CampaignTimelineItem[] }>({ nodes: [], edges: [], timeline: [] });
  const [validation, setValidation] = useState<RepoValidation | null>(null);
  const [setup, setSetup] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState<any[]>([]);
  const [pageCategory, setPageCategory] = useState(categories[0]?.id || "character");
  const [createVisibility, setCreateVisibility] = useState<"gm" | "players">("gm");
  const [createTemplatePath, setCreateTemplatePath] = useState("");
  const [showDemoPrompt, setShowDemoPrompt] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);
  const [navFilterInput, setNavFilterInput] = useState("");
  const [navFilter, setNavFilter] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [mediaFilterInput, setMediaFilterInput] = useState("");
  const [mediaFilter, setMediaFilter] = useState("");
  const [savedMediaFilters, setSavedMediaFilters] = useState<string[]>([]);
  const [selectedMediaPaths, setSelectedMediaPaths] = useState<string[]>([]);
  const [templateFilterInput, setTemplateFilterInput] = useState("");
  const [templateFilter, setTemplateFilter] = useState("");
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const debounce = useCallback((setter: (v: string) => void, value: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setter(value), 150);
  }, []);
  const [openNodes, setOpenNodes] = useState<Record<string, boolean>>({});
  const [openCats, setOpenCats] = useState<Record<string, boolean>>({});
  const publicSitesEnabled = false;
  const [publicSite, setPublicSite] = useState<{ slug: string; enabled: boolean; description?: string | null; tags?: string[]; communityKind?: string; contributionGuidelines?: string | null } | null>(null);
  const [syncState, setSyncState] = useState<{ dirty: string[]; conflicts: string[] } | null>(null);
  const [publicLinkName, setPublicLinkName] = useState(publicLinkInput(campaign.name));
  const [publicDescription, setPublicDescription] = useState("");
  const [publicTagInput, setPublicTagInput] = useState("");
  const [publicTags, setPublicTags] = useState<string[]>([]);
  const [publicCommunityKind, setPublicCommunityKind] = useState("campaign");
  const [publicContributionGuidelines, setPublicContributionGuidelines] = useState("");
  const [theme, setTheme] = useState<CampaignTheme>({});
  const requestedTab = useSearchParams().get("tab");
  const pendingReviews = pages.filter((page) => page.frontmatter.approvalStatus !== "approved").length;
  const pageTemplates = templates.filter((template) => template.category === pageCategory);

  useRepoRefresh(campaign.id, () => load(true));

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(`campaignrepo:media-filters:${campaign.id}`);
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed)) setSavedMediaFilters(parsed.map(String).filter(Boolean));
    } catch {
      setSavedMediaFilters([]);
    }
  }, [campaign.id]);

  useEffect(() => {
    try {
      window.localStorage.setItem(`campaignrepo:media-filters:${campaign.id}`, JSON.stringify(savedMediaFilters));
    } catch {
      // Browser storage is optional; filters still work for this session.
    }
  }, [campaign.id, savedMediaFilters]);

  async function load(preserveDrafts = false) {
    try {
      await loadWorkspace(preserveDrafts);
    } catch (error) {
      setPagesStatus("error");
      if (preserveDrafts) throw error;
    }
  }

  async function loadWorkspace(preserveDrafts: boolean) {
    const [pagesRes, graphRes, setupRes, templatesRes, mediaRes, validationRes, publicRes, themeRes, categoriesRes] = await Promise.all([
      fetch(`/api/campaigns/${campaign.id}/pages`),
      fetch(`/api/campaigns/${campaign.id}/graph`),
      campaign.role === "owner" ? fetch(`/api/campaigns/${campaign.id}/setup`) : Promise.resolve(null),
      canManage ? fetch(`/api/campaigns/${campaign.id}/templates`) : Promise.resolve(null),
      canManage ? fetch(`/api/campaigns/${campaign.id}/media`) : Promise.resolve(null),
      canManage ? fetch(`/api/campaigns/${campaign.id}/validation`) : Promise.resolve(null),
      publicSitesEnabled && canManage ? fetch(`/api/campaigns/${campaign.id}/public`) : Promise.resolve(null),
      canManage ? fetch(`/api/campaigns/${campaign.id}/theme`) : Promise.resolve(null),
      canManage ? fetch(`/api/campaigns/${campaign.id}/categories`) : Promise.resolve(null)
    ]);
    const pagesData = await pagesRes.json();
    const graphData = graphRes.ok ? await graphRes.json() : { nodes: [], edges: [], timeline: [] };
    const setupData = setupRes?.ok ? await setupRes.json() : { markdown: "" };
    const templatesData = templatesRes && templatesRes.ok ? await templatesRes.json() : { templates: [] };
    const mediaData = mediaRes && mediaRes.ok ? await mediaRes.json() : { media: [] };
    const validationData = validationRes && validationRes.ok ? await validationRes.json() : null;
    const publicData = publicRes && publicRes.ok ? await publicRes.json() : { site: null };
    const themeData = themeRes && themeRes.ok ? await themeRes.json() : { theme: {} };
    const categoriesData = categoriesRes && categoriesRes.ok ? await categoriesRes.json() : { categories };
    if (!pagesRes.ok || !Array.isArray(pagesData.pages)) throw new Error("Could not load pages.");
    setPagesStatus(pagesData.error || pagesData.cache?.refreshError ? "error" : "loaded");
    setPages(pagesData.pages);
    setMutedTags(pagesData.mutedTags || []);
    setSyncState(pagesData.sync || null);
    setGraph({ nodes: graphData.nodes || [], edges: graphData.edges || [], timeline: graphData.timeline || [] });
    setSetup(setupData.markdown || "");
    setTemplates(templatesData.templates || []);
    setMedia(mediaData.media || []);
    setValidation(validationData);
    setPublicSite(publicData.site || null);
    if (!preserveDrafts) {
      setPublicLinkName(publicData.site?.slug || publicLinkInput(campaign.name));
      setPublicDescription(publicData.site?.description || "");
      setPublicTags(publicData.site?.tags || []);
      setPublicCommunityKind(publicData.site?.communityKind || "campaign");
      setPublicContributionGuidelines(publicData.site?.contributionGuidelines || "");
      setTheme(themeData.theme || {});
      if (categoriesData.categories?.length) {
        setCampaignCategories(categoriesData.categories);
        if (!categoriesData.categories.some((category: { id: string }) => category.id === pageCategory)) setPageCategory(categoriesData.categories[0].id);
      }
    }
  }

  async function saveTheme(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const next: CampaignTheme = {
      preset: String(form.get("preset") || "") as CampaignTheme["preset"],
      accent: String(form.get("accent") || ""),
      accent2: String(form.get("accent2") || ""),
      displayFont: String(form.get("displayFont") || "") || undefined,
      banner: String(form.get("banner") || "") || undefined,
      logo: String(form.get("logo") || "") || undefined
    };
    setMessage(t("Saving theme...", "Сохраняем тему…"));
    const res = await fetch(`/api/campaigns/${campaign.id}/theme`, { method: "PUT", body: JSON.stringify({ theme: next }) });
    const data = await res.json();
    if (res.ok) {
      setTheme(data.theme || {});
      setMessage(t("Theme saved to campaign.yaml. Reload to see it everywhere.", "Тема сохранена в campaign.yaml. Обновите страницу, чтобы применить её."));
    } else {
      setMessage(data.error || t("Could not save theme.", "Не удалось сохранить тему."));
    }
  }

  async function setPublic(action: "publish" | "rotate" | "unpublish", slug?: string) {
    const res = await fetch(`/api/campaigns/${campaign.id}/public`, {
      method: action === "unpublish" ? "DELETE" : "POST",
      body: action === "unpublish" ? undefined : JSON.stringify({ action, slug })
    });
    const data = await res.json();
    if (res.ok) {
      setPublicSite(data.site || null);
      if (data.site?.slug) setPublicLinkName(data.site.slug);
      setMessage(action === "unpublish" ? "Public site taken offline." : action === "rotate" ? "Public link rotated - the old link no longer works." : "Public site published.");
    } else {
      setMessage(data.error || "Could not update public site.");
    }
  }

  async function savePublicLink(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await setPublic("publish", publicLinkName);
  }

  async function savePublicDescription(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const res = await fetch(`/api/campaigns/${campaign.id}/public`, {
      method: "POST",
      body: JSON.stringify({ action: "description", description: publicDescription })
    });
    const data = await res.json();
    if (res.ok) {
      setPublicSite((prev) => prev ? { ...prev, description: data.site?.description } : prev);
      setMessage("Gallery description saved.");
    }
  }

  function addPublicTag() {
    const tag = publicTagInput.trim().toLowerCase();
    if (!tag) return;
    setPublicTags((prev) => (prev.includes(tag) || prev.length >= 10 ? prev : [...prev, tag]));
    setPublicTagInput("");
  }

  async function savePublicTags(nextTags: string[]) {
    setPublicTags(nextTags);
    const res = await fetch(`/api/campaigns/${campaign.id}/public`, {
      method: "POST",
      body: JSON.stringify({ action: "tags", tags: nextTags })
    });
    if (res.ok) setMessage("Gallery tags saved.");
  }

  async function savePublicCommunity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const res = await fetch(`/api/campaigns/${campaign.id}/public`, {
      method: "POST",
      body: JSON.stringify({
        action: "community",
        communityKind: publicCommunityKind,
        contributionGuidelines: publicContributionGuidelines
      })
    });
    const data = await res.json();
    if (res.ok) {
      setPublicSite(data.site || null);
      setMessage("Community library settings saved.");
    } else {
      setMessage(data.error || "Could not save community settings.");
    }
  }

  async function saveCategories(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(t("Saving categories...", "Сохраняем категории…"));
    const cleaned = campaignCategories
      .map((category) => ({ id: categoryIdInput(category.id || category.label), label: category.label.trim() }))
      .filter((category) => category.id && category.label);
    const res = await fetch(`/api/campaigns/${campaign.id}/categories`, { method: "PUT", body: JSON.stringify({ categories: cleaned }) });
    const data = await res.json();
    if (res.ok) {
      setCampaignCategories(data.categories || cleaned);
      setMessage(t("Categories saved to campaign.yaml.", "Категории сохранены в campaign.yaml."));
    } else {
      setMessage(data.error || t("Could not save categories.", "Не удалось сохранить категории."));
    }
  }

  useEffect(() => { load(); }, [campaign.id]);

  // Remember the last category/template/visibility used to create a page, per
  // campaign — most pages are created in runs of the same kind, so prefill them.
  const createDefaultsKey = `cr-create-defaults-${campaign.id}`;
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(createDefaultsKey) || "{}");
      if (saved.category) setPageCategory(saved.category);
      if (saved.visibility === "gm" || saved.visibility === "players") setCreateVisibility(saved.visibility);
      if (typeof saved.templatePath === "string") setCreateTemplatePath(saved.templatePath);
    } catch { /* ignore malformed storage */ }
  }, [createDefaultsKey]);

  // Offer demo data once per campaign (managers only), on first visit in this browser.
  const demoPromptKey = `cr-demo-prompt-${campaign.id}`;
  const offerDemo = canManage && showDemoPrompt && pagesStatus === "loaded"
    && pages.every(page => page.slug === "getting-started");
  useEffect(() => {
    if (!canManage) return;
    try { if (!localStorage.getItem(demoPromptKey)) setShowDemoPrompt(true); } catch { /* ignore */ }
  }, [canManage, demoPromptKey]);

  function dismissDemoPrompt() {
    try { localStorage.setItem(demoPromptKey, "seen"); } catch { /* ignore */ }
    setShowDemoPrompt(false);
  }

  async function changeDemo(add: boolean) {
    if (!add && !window.confirm(t("Remove all demo pages from this campaign?", "Удалить все демонстрационные страницы из кампании?"))) return;
    setDemoBusy(true);
    setMessage(add ? t("Adding demo data…", "Добавляем примеры…") : t("Removing demo data…", "Удаляем примеры…"));
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}/demo`, { method: add ? "POST" : "DELETE" });
      if (!res.ok) throw new Error("Demo update failed.");
      const data = await res.json();
      dismissDemoPrompt();
      const count = add ? data.created : data.removed;
      setMessage(add && !count ? t("Demo pages already present.", "Примеры уже добавлены.")
        : add ? t(`Demo pages added: ${count}.`, `Добавлено демонстрационных страниц: ${count}.`)
        : t(`Demo pages removed: ${count}.`, `Удалено демонстрационных страниц: ${count}.`));
      await load();
    } catch {
      setMessage(t("Could not update demo pages. Refresh before retrying.", "Не удалось обновить примеры. Обновите страницу перед повторной попыткой."));
    } finally {
      setDemoBusy(false);
    }
  }

  async function createPage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage(t("Creating page...", "Создаём страницу…"));
    const form = new FormData(event.currentTarget);
    const category = String(form.get("category") || "");
    const visibility = String(form.get("visibility") || "gm");
    const templatePath = String(form.get("templatePath") || "");
    try { localStorage.setItem(createDefaultsKey, JSON.stringify({ category, visibility, templatePath })); } catch { /* ignore */ }
    const res = await fetch(`/api/campaigns/${campaign.id}/pages`, {
      method: "POST",
      body: JSON.stringify({ name: form.get("name"), category, visibility, templatePath: templatePath || undefined })
    });
    const data = await res.json();
    if ((res.ok || res.status === 409) && data.slug) {
      const editQuery = res.status === 409 ? "?edit=1" : "";
      window.location.href = `/campaigns/${campaign.id}/pages/${data.slug}${editQuery}`;
    }
    else setMessage(data.error || t("Could not create page.", "Не удалось создать страницу."));
  }

  // Provision the pinned "Campaign" home page on first use, then open it in the editor.
  async function createCampaignPage() {
    setMessage(t("Setting up the campaign page...", "Создаём главную страницу кампании…"));
    const res = await fetch(`/api/campaigns/${campaign.id}/pages`, {
      method: "POST",
      body: JSON.stringify({ name: "Campaign", category: "lore", visibility: "gm", content: campaignDataBody(campaign.name, campaign.gameType) })
    });
    const data = await res.json();
    if ((res.ok || res.status === 409) && data.slug) {
      const editQuery = res.status === 409 ? "" : "?edit=1";
      window.location.href = `/campaigns/${campaign.id}/pages/${data.slug}${editQuery}`;
    } else setMessage(data.error || t("Could not create the campaign page.", "Не удалось создать главную страницу кампании."));
  }

  async function createTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const tags = String(form.get("tags") || "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    const res = await fetch(`/api/campaigns/${campaign.id}/templates`, {
      method: "POST",
      body: JSON.stringify({
        name: form.get("templateName"),
        gameType: form.get("gameType"),
        category: form.get("templateCategory"),
        summary: form.get("summary"),
        tags,
        content: form.get("content")
      })
    });
    const data = await res.json();
    if (res.ok) {
      setTemplates((current) => [...current, data.template].sort((a, b) => `${a.gameType}:${a.category}:${a.name}`.localeCompare(`${b.gameType}:${b.category}:${b.name}`)));
      setMessage(t("Template saved to the campaign repo.", "Шаблон сохранён в кампании."));
      event.currentTarget.reset();
    } else {
      setMessage(data.error || t("Could not create template.", "Не удалось создать шаблон."));
    }
  }

  async function uploadMedia(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const file = form.get("file");
    if (!(file instanceof File) || !file.name) {
      setMessage(t("Choose a media file first.", "Сначала выберите файл."));
      return;
    }
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] || "");
      reader.onerror = () => reject(new Error("Could not read file."));
      reader.readAsDataURL(file);
    });
    const res = await fetch(`/api/campaigns/${campaign.id}/media`, {
      method: "POST",
      body: JSON.stringify({
        fileName: file.name,
        mimeType: file.type,
        base64,
        alt: form.get("alt"),
        caption: form.get("caption"),
        tags: String(form.get("tags") || "")
          .split(",")
          .map((tag) => tag.trim())
          .filter(Boolean)
      })
    });
    const data = await res.json();
    if (res.ok) {
      setMedia((current) => [data.media, ...current.filter((item) => item.path !== data.media.path)]);
      setMessage(t("Media uploaded to the campaign repo.", "Файл загружен в кампанию."));
      event.currentTarget.reset();
    } else {
      setMessage(data.error || t("Could not upload media.", "Не удалось загрузить файл."));
    }
  }

  async function deleteMedia(item: CampaignMedia) {
    if (!window.confirm(t(`Delete ${item.name} from the campaign repo?`, `Удалить файл «${item.name}» из кампании?`))) return;
    const res = await fetch(`/api/campaigns/${campaign.id}/media`, {
      method: "DELETE",
      body: JSON.stringify({ sha: item.sha, path: item.path })
    });
    const data = await res.json();
    if (res.ok) {
      setMedia((current) => current.filter((mediaItem) => mediaItem.path !== item.path));
      setMessage(t("Media deleted from the campaign repo.", "Файл удалён из кампании."));
    } else {
      setMessage(data.error || t("Could not delete media.", "Не удалось удалить файл."));
    }
  }

  async function renameMedia(item: CampaignMedia) {
    const nextName = window.prompt(t("Rename media file", "Переименовать файл"), item.name);
    if (!nextName || nextName === item.name) return;
    const res = await fetch(`/api/campaigns/${campaign.id}/media`, {
      method: "PATCH",
      body: JSON.stringify({ sha: item.sha, path: item.path, fileName: nextName })
    });
    const data = await res.json();
    if (res.ok) {
      setMedia((current) => [data.media, ...current.filter((mediaItem) => mediaItem.path !== item.path)]);
      setMessage(t("Media renamed in the campaign repo.", "Файл переименован."));
    } else {
      setMessage(data.error || t("Could not rename media.", "Не удалось переименовать файл."));
    }
  }

  async function togglePlayerAccess(item: CampaignMedia) {
    const res = await fetch(`/api/campaigns/${campaign.id}/media`, {
      method: "PATCH",
      body: JSON.stringify({ path: item.path, sha: item.sha, playerVisible: !item.playerVisible })
    });
    if (!res.ok) return setMessage(t("Could not change visibility. Reload the media library.", "Не удалось изменить видимость. Обновите медиатеку."));
    const data = await res.json();
    setMedia(current => current.map(old => old.path === item.path ? data.media : old));
  }

  async function editMediaMetadata(item: CampaignMedia) {
    const alt = window.prompt(t("Alt text or link label", "Альтернативный текст или подпись ссылки"), item.alt || item.name);
    if (alt === null) return;
    const caption = window.prompt(t("Caption", "Подпись"), item.caption || "");
    if (caption === null) return;
    const tagsInput = window.prompt(t("Tags, comma separated", "Метки через запятую"), item.tags?.join(", ") || "");
    if (tagsInput === null) return;
    const tags = tagsInput
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    const res = await fetch(`/api/campaigns/${campaign.id}/media`, {
      method: "PATCH",
      body: JSON.stringify({ sha: item.sha, path: item.path, alt, caption, tags })
    });
    const data = await res.json();
    if (res.ok) {
      setMedia((current) => [data.media, ...current.filter((mediaItem) => mediaItem.path !== item.path)]);
      setMessage(t("Media metadata updated.", "Описание файла обновлено."));
    } else {
      setMessage(data.error || t("Could not update media metadata.", "Не удалось обновить описание."));
    }
  }

  function saveCurrentMediaFilter() {
    const value = mediaFilterInput.trim() || mediaFilter.trim();
    if (!value) {
      setMessage(t("Type a media filter first, then save it.", "Введите фильтр, чтобы его сохранить."));
      return;
    }
    setSavedMediaFilters((current) => current.includes(value) ? current : [...current, value].sort((a, b) => a.localeCompare(b)));
    setMessage(t(`Saved media filter: ${value}`, `Фильтр сохранён: ${value}`));
  }

  function applySavedMediaFilter(value: string) {
    setMediaFilterInput(value);
    setMediaFilter(value);
  }

  function removeSavedMediaFilter(value: string) {
    setSavedMediaFilters((current) => current.filter((item) => item !== value));
  }

  function toggleMediaSelection(path: string, checked: boolean) {
    setSelectedMediaPaths((current) => checked ? Array.from(new Set([...current, path])) : current.filter((item) => item !== path));
  }

  async function bulkUpdateMedia(patch: { folder?: string; caption?: string; tags?: string[]; appendTags?: boolean }) {
    if (!selectedMediaPaths.length) {
      setMessage(t("Select media files first.", "Сначала выберите файлы."));
      return;
    }
    const res = await fetch(`/api/campaigns/${campaign.id}/media`, {
      method: "PATCH",
      body: JSON.stringify({ action: "bulk", paths: selectedMediaPaths, revisions: Object.fromEntries(media.map(item => [item.path, item.sha])), ...patch })
    });
    const data = await res.json();
    if (res.ok) {
      const updated = (data.media || []) as CampaignMedia[];
      setMedia((current) => {
        const changed = new Set(selectedMediaPaths);
        return [...updated, ...current.filter((item) => !changed.has(item.path) && !updated.some((next) => next.path === item.path))];
      });
      setSelectedMediaPaths([]);
      setMessage(t(`Files updated: ${updated.length}.`, `Обновлено файлов: ${updated.length}.`));
    } else {
      setMessage(data.error || t("Could not update selected media.", "Не удалось обновить выбранные файлы."));
    }
  }

  async function bulkMoveMedia() {
    const folder = window.prompt(t("Move selected media into folder under wiki/media", "Переместить файлы в папку внутри wiki/media"), "");
    if (folder === null) return;
    await bulkUpdateMedia({ folder });
  }

  async function bulkCaptionMedia() {
    const caption = window.prompt(t("Set caption for selected media", "Задать подпись выбранным файлам"), "");
    if (caption === null) return;
    await bulkUpdateMedia({ caption });
  }

  async function bulkTagMedia(appendTags: boolean) {
    const tagsInput = window.prompt(appendTags ? t("Append tags to selected media", "Добавить метки выбранным файлам") : t("Replace tags on selected media", "Заменить метки выбранных файлов"), "");
    if (tagsInput === null) return;
    const tags = tagsInput.split(",").map((tag) => tag.trim()).filter(Boolean);
    await bulkUpdateMedia({ tags, appendTags });
  }

  async function repairRepo() {
    const res = await fetch(`/api/campaigns/${campaign.id}/validation`, { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setValidation(data);
      setMessage(data.ok ? "Repo structure is healthy." : "Repair ran, but some checks still need attention.");
    } else {
      setMessage(data.error || "Could not repair repo structure.");
    }
  }

  async function rebuildIndex() {
    const res = await fetch(`/api/campaigns/${campaign.id}/search-index`, { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setMessage(`Search rebuilt for ${data.count} page${data.count === 1 ? "" : "s"}.`);
      await load();
    } else {
      setMessage(data.error || "Could not rebuild search.");
    }
  }

  async function syncNow() {
    setMessage("Flushing unsynced local edits to Git…");
    const res = await fetch(`/api/campaigns/${campaign.id}/sync`, { method: "POST" });
    const result = await res.json().catch(() => null);
    if (result?.error) setMessage(`Sync failed: ${result.error} — edits are still saved locally.`);
    else if (result?.conflicts?.length) setMessage(`Synced ${result.committed}; ${result.conflicts.length} conflict(s) — resolve them in the Health center.`);
    else setMessage(`Synced ${result?.committed ?? 0} page${result?.committed === 1 ? "" : "s"} to Git.`);
  }

  async function repairIndexes() {
    setMessage("Rebuilding manifest, search snapshot, and page cache from page source…");
    const res = await fetch(`/api/campaigns/${campaign.id}/repair`, { method: "POST" });
    const report = await res.json().catch(() => null);
    if (report && Array.isArray(report.steps)) {
      setMessage(report.steps.map((step: { ok: boolean; detail: string }) => `${step.ok ? "✓" : "✕"} ${step.detail}`).join(" "));
      await load();
    } else {
      setMessage(report?.error || "Repair failed to run.");
    }
  }

  async function copyText(text: string) {
    await navigator.clipboard.writeText(text);
    setMessage(t("Copied Markdown link.", "Ссылка в формате Markdown скопирована."));
  }

  async function runSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = new FormData(event.currentTarget).get("q");
    const res = await fetch(`/api/search?campaignId=${campaign.id}&q=${encodeURIComponent(String(q || ""))}`);
    const data = await res.json();
    setSearch(data.results || []);
  }

  const tabs = canManage
    ? [
        { id: "pages", label: t("Pages", "Страницы") },
        { id: "world", label: t("World", "Мир") },
        { id: "media", label: t("Media", "Медиа") },
        { id: "templates", label: t("Templates", "Шаблоны") },
        { id: "settings", label: t("Settings", "Настройки") }
      ]
    : [{ id: "world", label: t("World", "Мир") }];

  const tab = tabs.find(item => item.id === requestedTab)?.id ?? tabs[0].id;
  function setTab(next: string) {
    const url = new URL(window.location.href);
    if (next === "pages") url.searchParams.delete("tab");
    else url.searchParams.set("tab", next);
    window.history.replaceState(null, "", url);
  }

  // Sidebar: category sections, each with the parent->child hierarchy nested inside.
  const navFilterLc = navFilter.trim().toLowerCase();
  const pageByParentRef = new Map<string, WikiPage>();
  for (const page of pages) {
    pageByParentRef.set(page.slug.toLowerCase(), page);
    pageByParentRef.set(pageLookupKey(page.slug), page);
    pageByParentRef.set(page.frontmatter.name.toLowerCase(), page);
    pageByParentRef.set(pageLookupKey(page.frontmatter.name), page);
    for (const alias of page.frontmatter.aliases || []) {
      pageByParentRef.set(String(alias).toLowerCase(), page);
      pageByParentRef.set(pageLookupKey(String(alias)), page);
    }
  }
  const parentPageFor = (parent?: string) => parent ? pageByParentRef.get(parent.toLowerCase()) || pageByParentRef.get(pageLookupKey(parent)) : undefined;
  // Muted tags hide bulk-generated pages from navigation only. `pages` stays
  // complete so the graph, bulk edit, review queue, and repair see everything.
  // An entry is a bare tag ("generated") or a category selector ("category:item").
  const isMuted = (page: WikiPage) => mutedTags.length > 0
    && (mutedTags.includes(`category:${String(page.frontmatter.category || "").trim().toLowerCase()}`)
      || (page.frontmatter.tags || []).some((tag) => mutedTags.includes(String(tag).trim().toLowerCase())));
  const mutedCount = mutedTags.length ? pages.filter(isMuted).length : 0;
  const navPages = showMuted || !mutedCount ? pages : pages.filter((page) => !isMuted(page));
  const sortedPages = [...navPages].sort((a, b) => a.frontmatter.name.localeCompare(b.frontmatter.name));
  // A child nests under its parent only when both share a category.
  const childrenByParent = new Map<string, WikiPage[]>();
  for (const page of sortedPages) {
    const parentPage = parentPageFor(page.frontmatter.parent);
    if (parentPage && parentPage.frontmatter.category === page.frontmatter.category) {
      childrenByParent.set(parentPage.slug, [...(childrenByParent.get(parentPage.slug) || []), page]);
    }
  }
  const catDot = (page: WikiPage) => <span className="cat-dot" style={{ background: `var(--cat-${page.frontmatter.category}, var(--gold))` }} />;
  const displayCategory = (id: string) => categoryLabel(id, locale, campaignCategories.find(cat => cat.id === id)?.label);
  const navCategories = [
    ...campaignCategories,
    ...Array.from(new Set(pages.map((page) => page.frontmatter.category)))
      .filter((id) => !campaignCategories.some((category) => category.id === id))
      .map((id) => ({ id, label: id }))
  ];
  const navLink = (page: WikiPage, depth: number): ReactNode => {
    const kids = childrenByParent.get(page.slug) || [];
    const isOpen = openNodes[page.slug] ?? false;
    const expandLabel = isOpen ? t("Collapse", "Свернуть") : t("Expand", "Развернуть");
    return (
      <div className="nav-tree-item" key={page.slug}>
        <div className="nav-tree-row" style={{ paddingLeft: depth * 14 }}>
          {kids.length ? (
            <button
              type="button"
              className="nav-tree-toggle"
              aria-expanded={isOpen}
              aria-label={`${expandLabel} · ${page.frontmatter.name} (${kids.length})`}
              title={expandLabel}
              onClick={() => setOpenNodes((s) => ({ ...s, [page.slug]: !isOpen }))}
            >
              {isOpen ? <ChevronDown aria-hidden="true" size={18} /> : <ChevronRight aria-hidden="true" size={18} />}
            </button>
          ) : (
            <span className="nav-tree-spacer" />
          )}
          <Link className="nav-link nav-tree-link" href={`/campaigns/${campaign.id}/pages/${page.slug}`}>
            {catDot(page)}
            <span className="nav-tree-name">{page.frontmatter.name}</span>
            {syncState?.conflicts.includes(page.slug) ? (
              <span className="nav-sync-badge nav-sync-conflict" title={t("Local and remote versions conflict — resolve in the Health center", "Конфликт версий. Разрешите его в разделе диагностики.")}>⚠</span>
            ) : syncState?.dirty.includes(page.slug) ? (
              <span className="nav-sync-badge nav-sync-dirty" title={t("Saved locally — not yet committed to Git", "Сохранено локально. Изменения ещё не попали в Git.")}>●</span>
            ) : null}
            {kids.length > 0 && <span className="nav-tree-child-count" title={t("Direct child pages", "Вложенные страницы")}>{kids.length}</span>}
          </Link>
        </div>
        {kids.length > 0 && isOpen && kids.map((child) => navLink(child, depth + 1))}
      </div>
    );
  };
  const campaignPage = pages.find((page) => page.slug === CAMPAIGN_PAGE_SLUG);
  const navTree: ReactNode = navCategories.map((cat) => {
    const catPages = sortedPages.filter((page) => page.frontmatter.category === cat.id && page.slug !== CAMPAIGN_PAGE_SLUG);
    const visible = navFilterLc ? catPages.filter((page) => page.frontmatter.name.toLowerCase().includes(navFilterLc)) : catPages;
    if (navFilterLc && visible.length === 0) return null;
    const open = navFilterLc ? true : (openCats[cat.id] ?? catPages.length > 0);
    const roots = catPages.filter((page) => {
      const parentPage = parentPageFor(page.frontmatter.parent);
      return !(parentPage && parentPage.frontmatter.category === cat.id);
    });
    return (
      <div className="nav-group" key={cat.id}>
        <button type="button" className="nav-group-header" aria-expanded={open} onClick={() => setOpenCats((s) => ({ ...s, [cat.id]: !open }))}>
          <span className="nav-group-title">{open ? "▾" : "▸"} {displayCategory(cat.id)}</span>
          <span className="nav-count">{catPages.length}</span>
        </button>
        {open && (navFilterLc
          ? visible.map((page) => (
              <Link className="nav-link nav-tree-link nav-tree-filtered" key={page.slug} href={`/campaigns/${campaign.id}/pages/${page.slug}`}>{catDot(page)}{page.frontmatter.name}</Link>
            ))
          : roots.map((page) => navLink(page, 0)))}
      </div>
    );
  });
  const mutedNotice = mutedCount > 0 ? (
    <button type="button" className="nav-muted-toggle" onClick={() => setShowMuted((s) => !s)}
      title={t(`Pages tagged ${mutedTags.join(", ")} are available by direct link.`, `Страницы с метками ${mutedTags.join(", ")} доступны по прямой ссылке.`)}>
      {showMuted ? t("Hide muted pages", "Скрыть исключённые страницы") : t("Show muted pages", "Показать исключённые страницы")} ({mutedCount})
    </button>
  ) : null;
  const mediaFilterLc = mediaFilter.trim().toLowerCase();
  const filteredMedia = media.filter((item) =>
    !mediaFilterLc || [item.name, item.path, item.mediaType, item.alt, item.caption, ...(item.tags || [])].filter(Boolean).join(" ").toLowerCase().includes(mediaFilterLc)
  );
  const filteredMediaPaths = filteredMedia.map((item) => item.path);
  const selectedVisibleMedia = filteredMedia.filter((item) => selectedMediaPaths.includes(item.path));
  const templateFilterLc = templateFilter.trim().toLowerCase();
  const templatesByGame = gameTypes.map((gameType) => ({
    gameType,
    templates: templates.filter((template) =>
      template.gameType === gameType &&
      (!templateFilterLc || [template.name, template.category, displayCategory(template.category), template.summary, template.path].filter(Boolean).join(" ").toLowerCase().includes(templateFilterLc))
    )
  }));
  const visibleTemplateGroups = templateFilterLc ? templatesByGame.filter((group) => group.templates.length > 0) : templatesByGame;
  // Timeline grouped into eras, eras ordered by their earliest event date.
  const timelineEras = (() => {
    const groups = new Map<string, CampaignTimelineItem[]>();
    for (const item of graph.timeline) {
      const key = item.era?.trim() || t("Unsorted", "Без эпохи");
      groups.set(key, [...(groups.get(key) || []), item]);
    }
    return [...groups.entries()]
      .map(([name, items]) => ({ name, items, first: [...items.map((i) => i.eventDate || "9999")].sort()[0] }))
      .sort((a, b) => a.first.localeCompare(b.first) || a.name.localeCompare(b.name))
      .map(({ name, items }) => ({ name, items }));
  })();
  const linkedNodes = graph.nodes
    .map((node) => ({
      ...node,
      linkCount: node.outgoingLinks.length + node.backlinks.length + node.keyLinks.length,
      missingLinks: graph.edges.filter((edge) => edge.source === node.slug && edge.missing).length
    }))
    .filter((node) => node.linkCount > 0 || node.missingLinks > 0)
    .sort((a, b) => b.linkCount - a.linkCount || a.name.localeCompare(b.name))
    .slice(0, 12);
  const graphMapNodes = linkedNodes.slice(0, 10).map((node, index, list) => {
    const angle = list.length === 1 ? -Math.PI / 2 : (index / list.length) * Math.PI * 2 - Math.PI / 2;
    const rx = 220;
    const ry = 105;
    return {
      ...node,
      x: 260 + Math.cos(angle) * rx,
      y: 145 + Math.sin(angle) * ry
    };
  });
  const graphMapNodeLookup = new Map(graphMapNodes.map((node) => [node.slug, node]));
  const graphMapEdges = graph.edges
    .filter((edge) => !edge.missing && graphMapNodeLookup.has(edge.source) && graphMapNodeLookup.has(edge.target))
    .slice(0, 28);
  const shortLabel = (value: string) => (value.length > 18 ? `${value.slice(0, 16)}...` : value);

  return (
    <section className="workspace" id="main-content">
      <button
        type="button"
        className="mobile-nav-toggle"
        aria-label={navOpen ? t("Close page directory", "Закрыть список страниц") : t("Page directory", "Список страниц")}
        aria-expanded={navOpen}
        onClick={() => setNavOpen((v) => !v)}
      >
        <span aria-hidden>{navOpen ? "✕" : "☰"}</span>
        {t("Page directory", "Список страниц")}
      </button>
      <aside className={`side-nav${navOpen ? " nav-open" : ""}`}>
        <form onSubmit={runSearch} className="stack">
          <input name="q" aria-label={t("Search this repo", "Поиск по кампании")} placeholder={t("Search this repo", "Поиск по кампании")} />
          <button>{t("Search", "Поиск")}</button>
        </form>
        {search.map((row) => (
          <Link key={row.id} href={row.category === "media" ? `/campaigns/${campaign.id}?tab=media` : `/campaigns/${campaign.id}/pages/${row.slug}`} className="nav-link">
            {row.title}
          </Link>
        ))}
        <input className="nav-filter" value={navFilterInput} onChange={(event) => { setNavFilterInput(event.target.value); debounce(setNavFilter, event.target.value); }} aria-label={t("Filter pages", "Фильтр по названию")} placeholder={t("Filter pages", "Фильтр по названию")} />
        {campaignPage ? (
          <Link href={`/campaigns/${campaign.id}/pages/${campaignPage.slug}`} className="nav-link nav-tree-link nav-pinned">
            <span aria-hidden="true">📖</span>
            <span className="nav-tree-name">{campaignPage.frontmatter.name || t("Campaign", "Кампания")}</span>
          </Link>
        ) : canManage ? (
          <button type="button" onClick={createCampaignPage} className="nav-link nav-tree-link nav-pinned" title={t("Create the campaign home page", "Создать главную страницу кампании")}>
            <span aria-hidden="true">📖</span>
            <span className="nav-tree-name">{t("Campaign", "Кампания")}</span>
            <span className="nav-pinned-add" aria-hidden="true">＋</span>
          </button>
        ) : null}
        {navTree}
        {mutedNotice}
        {campaign.role === "owner" && <>
          <a className="nav-link nav-tool-link" href={`/api/campaigns/${campaign.id}/export?format=zip`}>{t("Export ZIP", "Экспорт ZIP")}</a>
          <a className="nav-link nav-tool-link" href={`/api/campaigns/${campaign.id}/export?format=json`}>{t("Export JSON", "Экспорт JSON")}</a>
        </>}
        {canManage && pendingReviews > 0 && (
          <Link href={`/campaigns/${campaign.id}/admin`} className="review-callout">
            {t("Awaiting review", "Ожидают проверки")}: {pendingReviews}
          </Link>
        )}
      </aside>

      <div className="workspace-main">
        {tabs.length > 1 && (
          <nav className="tabs">
            {tabs.map((item) => (
              <button type="button" key={item.id} aria-pressed={tab === item.id} className={tab === item.id ? "tab active" : "tab"} onClick={() => setTab(item.id)}>{item.label}</button>
            ))}
          </nav>
        )}
        {pagesStatus === "error" && (
          <p role="alert" className="error">{t("Could not refresh the campaign. The page list may be incomplete.", "Не удалось обновить кампанию. Список страниц может быть неполным.")}</p>
        )}
        {canManage && tab === "pages" && (
          <section className="panel create-page-panel">
            <h2>{t("Create page", "Создать страницу")}</h2>
            <p className="muted create-page-hint">{t("Your last category, template, and visibility are remembered for the next page.", "Выбранные категория, шаблон и видимость сохранятся для следующей страницы.")}</p>
            <form onSubmit={createPage} className="stack">
              <label>{t("Name", "Название")}<input name="name" required placeholder={t("Avery Stone", "Анна Белова")} /></label>
              <div className="create-page-grid">
                <label>{t("Category", "Категория")}<select name="category" value={pageCategory} onChange={(event) => setPageCategory(event.target.value)}>{campaignCategories.map((cat) => <option key={cat.id} value={cat.id}>{displayCategory(cat.id)}</option>)}</select></label>
                <label>{t("Template", "Шаблон")}<select name="templatePath" value={pageTemplates.some((t) => t.path === createTemplatePath) ? createTemplatePath : ""} onChange={(event) => setCreateTemplatePath(event.target.value)}><option value="">{t("Starter default", "Базовый шаблон")}</option>{pageTemplates.map((template) => <option key={template.path} value={template.path}>{template.gameType} - {displayCategory(template.category)} - {template.name}</option>)}</select></label>
                <label>{t("Visibility", "Видимость")}<select name="visibility" value={createVisibility} onChange={(event) => setCreateVisibility(event.target.value as "gm" | "players")}><option value="gm">{t("GM only", "Только мастеру")}</option><option value="players">{t("Player visible", "Видно игрокам")}</option></select></label>
              </div>
              <button>{t("Create page", "Создать страницу")}</button>
            </form>
            {offerDemo ? (
              <div className="demo-controls">
                <span className="muted">{t(
                  `Explore ${campaign.gameType} with linked demo pages. You can remove them later.`,
                  `Посмотрите, как связаны страницы в ${campaign.gameType}. Примеры можно удалить позже.`
                )}</span>
                <div className="demo-controls-actions">
                  <button type="button" className="secondary small" disabled={demoBusy} onClick={() => changeDemo(true)}>{t("Add demo pages", "Добавить примеры")}</button>
                  <button type="button" className="secondary small" disabled={demoBusy} onClick={dismissDemoPrompt}>{t("No thanks", "Пропустить")}</button>
                </div>
              </div>
            ) : (
              <details>
                <summary>{t("Demo pages", "Демонстрационные страницы")}</summary>
                <div className="demo-controls-actions">
                  <button type="button" className="secondary small" disabled={demoBusy} onClick={() => changeDemo(true)}>{t("Add demo pages", "Добавить примеры")}</button>
                  <button type="button" className="secondary small" disabled={demoBusy} onClick={() => changeDemo(false)}>{t("Remove demo pages", "Удалить примеры")}</button>
                </div>
              </details>
            )}
          </section>
        )}

        {tab === "world" && (
        <section className="dashboard-grid lore-grid">
          <div className="panel relationship-map-panel">
            <h2>{t("Relationship Map", "Карта связей")}</h2>
            {graphMapNodes.length > 1 ? (
              <svg className="relationship-map" viewBox="0 0 520 290" role="img" aria-label={t("Campaign relationship map", "Карта связей кампании")}>
                {graphMapEdges.map((edge, index) => {
                  const source = graphMapNodeLookup.get(edge.source)!;
                  const target = graphMapNodeLookup.get(edge.target)!;
                  return (
                    <line
                      key={`${edge.source}-${edge.target}-${index}`}
                      x1={source.x}
                      y1={source.y}
                      x2={target.x}
                      y2={target.y}
                      className={edge.label === "key link" ? "key-edge" : ""}
                    />
                  );
                })}
                {graphMapNodes.map((node) => (
                  <a key={node.slug} href={`/campaigns/${campaign.id}/pages/${node.slug}`}>
                    <g className={`graph-node graph-node-${node.category}`}>
                      <circle cx={node.x} cy={node.y} r="25" />
                      <text x={node.x} y={node.y + 43} textAnchor="middle">{shortLabel(node.name)}</text>
                    </g>
                  </a>
                ))}
              </svg>
            ) : (
              <p className="muted">{t("Add wiki links or key links to draw the relationship map.", "Добавьте ссылки на другие страницы, чтобы построить карту связей.")}</p>
            )}
          </div>

          <div className="panel">
            <h2>{t("Timeline", "Хронология")}</h2>
            {timelineEras.length ? (
              <div className="timeline">
                {timelineEras.map((era) => (
                  <div className="timeline-era" key={era.name}>
                    <h3 className="timeline-era-head">{era.name}</h3>
                    <div className="timeline-track-line">
                      {era.items.map((item) => (
                        <Link key={item.slug} href={`/campaigns/${campaign.id}/pages/${item.slug}`} className="timeline-event">
                          <span className="timeline-dot" />
                          <span className="timeline-date">{item.eventDate || "—"}</span>
                          <span className="timeline-body">
                            <strong>{item.name}</strong>
                            {item.track && <span className="timeline-track-badge">{item.track}</span>}
                            {item.summary && <small>{item.summary}</small>}
                          </span>
                        </Link>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="muted">{t("Create Event pages (set an Event date and optional Era) to build the campaign timeline.", "Создайте страницы событий с датами. Чтобы сгруппировать их по эпохам, укажите эпоху.")}</p>
            )}
          </div>

          <div className="panel">
            <h2>{t("Relationships", "Связи")}</h2>
            <div className="relationship-list">
              {linkedNodes.map((node) => (
                <article key={node.slug} className="relationship-row">
                  <div>
                    <Link href={`/campaigns/${campaign.id}/pages/${node.slug}`}><strong>{node.name}</strong></Link>
                    <span>{displayCategory(node.category)} · {formatCount(locale, node.linkCount, { en: ["link", "links"], ru: ["связь", "связи", "связей"] })}{node.missingLinks ? t(` · ${node.missingLinks} missing`, ` · нет страниц: ${node.missingLinks}`) : ""}</span>
                  </div>
                  <p>
                    {t("Out", "Исходящие")}: {node.outgoingLinks.length} · {t("Back", "Обратные")}: {node.backlinks.length} · {t("Key", "Ключевые")}: {node.keyLinks.length}
                  </p>
                </article>
              ))}
              {!linkedNodes.length && <p className="muted">{t("Use wiki links like [[Old Harbor]] to grow relationships.", "Связывайте страницы ссылками вида [[Старая гавань]].")}</p>}
            </div>
          </div>
        </section>
        )}

        {canManage && tab === "media" && (
          <section className="dashboard-grid media-grid">
            <div className="panel">
              <h2>{t("Media Manager", "Загрузка файлов")}</h2>
              <form onSubmit={uploadMedia} className="stack">
                <label>{t("Media file", "Файл")}<input name="file" type="file" accept="image/*,application/pdf,audio/*" required /></label>
                <label>{t("Alt text or link label", "Альтернативный текст или подпись ссылки")}<input name="alt" placeholder={t("Regional map", "Карта региона")} /></label>
                <label>{t("Caption", "Подпись")}<input name="caption" placeholder={t("Player-facing map of the highport", "Карта порта для игроков")} /></label>
                <label>{t("Tags", "Метки")}<input name="tags" placeholder={t("map, handout, jardin", "карта, раздаточный материал, сад")} /></label>
                <button>{t("Upload to /wiki/media", "Загрузить в /wiki/media")}</button>
              </form>
            </div>

            <div className="panel media-library">
              <h2>{t("Media Library", "Медиатека")}</h2>
              <div className="media-cleanup-bar">
                <input type="search" className="library-filter" value={mediaFilterInput} onChange={(event) => { setMediaFilterInput(event.target.value); debounce(setMediaFilter, event.target.value); }} aria-label={t("Filter media by name, type, caption, or tag", "Название, формат, подпись или метка")} placeholder={t("Filter media by name, type, caption, or tag", "Название, формат, подпись или метка")} />
                <button type="button" className="secondary" onClick={saveCurrentMediaFilter}>{t("Save filter", "Сохранить фильтр")}</button>
              </div>
              {savedMediaFilters.length > 0 && (
                <div className="media-filter-chips">
                  {savedMediaFilters.map((filter) => (
                    <span key={filter} className="tag-chip">
                      <button type="button" className="linklike" onClick={() => applySavedMediaFilter(filter)}>{filter}</button>
                      <button type="button" className="linklike" aria-label={t(`Remove ${filter}`, `Удалить ${filter}`)} onClick={() => removeSavedMediaFilter(filter)}>x</button>
                    </span>
                  ))}
                </div>
              )}
              {filteredMedia.length > 0 && (
                <div className="media-bulk-bar">
                  <label className="checkbox-line">
                    <input
                      type="checkbox"
                      checked={filteredMedia.length > 0 && filteredMedia.every((item) => selectedMediaPaths.includes(item.path))}
                      onChange={(event) => {
                        if (event.target.checked) setSelectedMediaPaths((current) => Array.from(new Set([...current, ...filteredMediaPaths])));
                        else setSelectedMediaPaths((current) => current.filter((path) => !filteredMediaPaths.includes(path)));
                      }}
                    />
                    {t("Select visible", "Выбрать видимые")}
                  </label>
                  <span className="muted">{t("Selected", "Выбрано")}: {selectedVisibleMedia.length}</span>
                  <button type="button" className="secondary" disabled={!selectedMediaPaths.length} onClick={bulkMoveMedia}>{t("Move", "Переместить")}</button>
                  <button type="button" className="secondary" disabled={!selectedMediaPaths.length} onClick={bulkCaptionMedia}>{t("Caption", "Подпись")}</button>
                  <button type="button" className="secondary" disabled={!selectedMediaPaths.length} onClick={() => bulkTagMedia(false)}>{t("Replace tags", "Заменить метки")}</button>
                  <button type="button" className="secondary" disabled={!selectedMediaPaths.length} onClick={() => bulkTagMedia(true)}>{t("Append tags", "Добавить метки")}</button>
                </div>
              )}
              <div className="media-list">
                {filteredMedia.map((item) => (
                  <article key={item.path} className="media-row">
                    <label className="media-select" aria-label={t(`Select ${item.name}`, `Выбрать ${item.name}`)}>
                      <input type="checkbox" checked={selectedMediaPaths.includes(item.path)} onChange={(event) => toggleMediaSelection(item.path, event.target.checked)} />
                    </label>
                    <div className={`media-preview media-preview-${item.mediaType}`}>
                      {item.downloadUrl && item.mediaType === "image" && <img src={item.downloadUrl} alt={item.alt || item.name} loading="lazy" decoding="async" />}
                      {item.downloadUrl && item.mediaType === "pdf" && <iframe title={item.alt || item.name} src={item.downloadUrl} />}
                      {item.downloadUrl && item.mediaType === "audio" && <audio controls src={item.downloadUrl} />}
                      {(!item.downloadUrl || item.mediaType === "other") && <span>{item.mediaType}</span>}
                    </div>
                    <div>
                      <strong>{item.name}</strong>
                      <span>{item.mediaType} · {item.path}</span>
                      {item.caption && <span>{item.caption}</span>}
                      {Boolean(item.tags?.length) && <span>{item.tags?.join(", ")}</span>}
                      <code>{item.markdown}</code>
                    </div>
                    <div className="member-actions">
                      <button type="button" className="secondary" onClick={() => copyText(item.markdown)}>{t("Copy Markdown", "Копировать Markdown")}</button>
                      <button type="button" className="secondary" onClick={() => editMediaMetadata(item)}>{t("Edit Metadata", "Изменить описание")}</button>
                      <button type="button" className="secondary" onClick={() => renameMedia(item)}>{t("Rename", "Переименовать")}</button>
                      <button type="button" className="secondary" onClick={() => togglePlayerAccess(item)}>{item.playerVisible ? t("Hide from players", "Скрыть от игроков") : t("Publish to players", "Открыть игрокам")}</button>
                      {item.downloadUrl && <a className="button secondary" href={item.downloadUrl}>{t("Open", "Открыть")}</a>}
                      <button type="button" className="danger" onClick={() => deleteMedia(item)}>{t("Delete", "Удалить")}</button>
                    </div>
                  </article>
                ))}
                {!media.length && <p className="muted">{t("No media uploaded yet.", "Файлов пока нет.")}</p>}
                {media.length > 0 && !filteredMedia.length && <p className="muted">{t("No media matches this filter.", "Нет файлов по этому фильтру.")}</p>}
              </div>
            </div>
          </section>
        )}

        {canManage && tab === "templates" && (
          <section className="dashboard-grid">
            <div className="panel">
              <h2>{t("Template Creator", "Создание шаблона")}</h2>
              <form onSubmit={createTemplate} className="stack">
                <label>{t("Template name", "Название шаблона")}<input name="templateName" required placeholder={t("Faction Patron", "Покровитель фракции")} /></label>
                <label>{t("Game type", "Игровая система")}<select name="gameType" defaultValue={campaign.gameType}>{gameTypeGroups.map((group) => (
                  <optgroup key={group.label} label={group.label}>{group.types.map((type) => <option key={type}>{type}</option>)}</optgroup>
                ))}</select></label>
                <label>{t("Content type", "Категория")}<select name="templateCategory">{campaignCategories.map((cat) => <option key={cat.id} value={cat.id}>{displayCategory(cat.id)}</option>)}</select></label>
                <label>{t("Summary", "Описание")}<input name="summary" placeholder={t("Reusable structure for...", "Заготовка для…")} /></label>
                <label>{t("Tags", "Метки")}<input name="tags" placeholder={t("traveller, patron, navy", "путешественник, покровитель, флот")} /></label>
                <label>{t("Markdown body", "Содержимое в Markdown")}<textarea name="content" rows={10} placeholder={t("# {{name}}\n\n## Overview\n\n:::gm\nSecret notes.\n:::", "# {{name}}\n\n## Описание\n\n:::gm\nСекретные заметки.\n:::")} /></label>
                <button>{t("Save template", "Сохранить шаблон")}</button>
              </form>
            </div>

            <div className="panel template-library">
              <h2>{t("Template Library", "Библиотека шаблонов")}</h2>
              <input type="search" className="library-filter" value={templateFilterInput} onChange={(event) => { setTemplateFilterInput(event.target.value); debounce(setTemplateFilter, event.target.value); }} aria-label={t("Filter templates by name, category, or summary", "Название, категория или описание")} placeholder={t("Filter templates by name, category, or summary", "Название, категория или описание")} />
              {visibleTemplateGroups.map((group) => (
                <div key={group.gameType} className="template-group">
                  <h3>{group.gameType}</h3>
                  {group.templates.map((template) => (
                    <article key={template.path} className="template-row">
                      <strong>{template.name}</strong>
                      <span>{displayCategory(template.category)} · {template.path}</span>
                      {template.summary && <p>{template.summary}</p>}
                    </article>
                  ))}
                  {!group.templates.length && <p className="muted">{t("No templates yet.", "Пока нет шаблонов.")}</p>}
                </div>
              ))}
              {templateFilterLc && !visibleTemplateGroups.length && <p className="muted">{t("No templates match this filter.", "Нет шаблонов по этому фильтру.")}</p>}
            </div>
          </section>
        )}

        {publicSitesEnabled && canManage && tab === "settings" && (
          <section className="panel">
            <div className="section-heading">
              <div>
                <h2>Public site</h2>
                <p className="muted">Publish a read-only, no-login world of your player-visible, approved pages at a shareable link.</p>
              </div>
              <div className="member-actions">
                {publicSite?.enabled ? (
                  <>
                    <a className="button secondary" href={`/site/${publicSite.slug}`} target="_blank" rel="noreferrer">Open public site</a>
                    <button type="button" className="danger" onClick={() => setPublic("unpublish")}>Unpublish</button>
                  </>
                ) : (
                  <button type="button" onClick={() => setPublic("publish", publicLinkName)}>{publicSite ? "Re-publish" : "Publish public site"}</button>
                )}
              </div>
            </div>
            <form onSubmit={savePublicLink} className="public-link-form">
              <label htmlFor="public-link-name">Public link name</label>
              <div className="public-link-editor">
                <span>/site/</span>
                <input
                  id="public-link-name"
                  value={publicLinkName}
                  onChange={(event) => setPublicLinkName(publicLinkInput(event.target.value))}
                  placeholder="sparks-of-the-past"
                  autoComplete="off"
                />
                <button type="submit">{publicSite ? "Save link name" : "Publish public site"}</button>
              </div>
              <p className="muted">Use letters, numbers, and hyphens. Changing this updates the public URL.</p>
            </form>
            {publicSite?.enabled ? (
              <>
                <div className="public-share">
                  <label>Shareable link</label>
                  <div className="public-share-row">
                    <code>{`/site/${publicSite.slug}`}</code>
                    <button type="button" className="secondary" onClick={() => copyText(`${window.location.origin}/site/${publicSite.slug}`)}>Copy link</button>
                    <button type="button" className="secondary" onClick={() => { if (window.confirm("Rotate the link? The current public URL will stop working.")) setPublic("rotate"); }}>Rotate link</button>
                  </div>
                  <p className="muted">Anyone with this link can read player-visible pages — no account needed. GM-only blocks and unapproved pages are never exposed.</p>
                </div>
                <form onSubmit={savePublicDescription} className="stack" style={{ marginTop: 12 }}>
                  <label>Gallery description
                    <textarea
                      value={publicDescription}
                      onChange={(e) => setPublicDescription(e.target.value)}
                      placeholder="A brief description shown in the public gallery (1–2 sentences)."
                      rows={2}
                      maxLength={280}
                      style={{ resize: "vertical" }}
                    />
                  </label>
                  <button type="submit" className="secondary">Save description</button>
                </form>
                <div className="stack" style={{ marginTop: 12 }}>
                  <label htmlFor="public-tag-input">Gallery tags <span className="muted" style={{ fontWeight: 400 }}>(genre / tone — help players discover your world)</span></label>
                  {publicTags.length > 0 && (
                    <div className="public-tag-list">
                      {publicTags.map((tag) => (
                        <span key={tag} className="public-tag-chip">
                          {tag}
                          <button type="button" aria-label={`Remove ${tag}`} onClick={() => savePublicTags(publicTags.filter((t) => t !== tag))}>✕</button>
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="public-tag-add">
                    <input
                      id="public-tag-input"
                      value={publicTagInput}
                      onChange={(e) => setPublicTagInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addPublicTag(); } }}
                      placeholder="e.g. dark-fantasy, sci-fi, horror"
                      maxLength={24}
                      disabled={publicTags.length >= 10}
                    />
                    <button type="button" className="secondary" onClick={addPublicTag} disabled={!publicTagInput.trim() || publicTags.length >= 10}>Add tag</button>
                    <button type="button" onClick={() => savePublicTags(publicTags)}>Save tags</button>
                  </div>
                </div>
                <form onSubmit={savePublicCommunity} className="stack" style={{ marginTop: 12 }}>
                  <label>Library type
                    <select value={publicCommunityKind} onChange={(e) => setPublicCommunityKind(e.target.value)}>
                      <option value="campaign">Campaign world</option>
                      <option value="template">Reusable template</option>
                      <option value="starter">Starter campaign</option>
                      <option value="system-pack">System pack</option>
                    </select>
                  </label>
                  <label>Contribution guidance
                    <textarea
                      value={publicContributionGuidelines}
                      onChange={(e) => setPublicContributionGuidelines(e.target.value)}
                      placeholder="Tell visitors what kinds of fixes, pages, or additions you welcome."
                      rows={3}
                      maxLength={600}
                      style={{ resize: "vertical" }}
                    />
                  </label>
                  <button type="submit" className="secondary">Save library settings</button>
                </form>
              </>
            ) : (
              <p className="muted">{publicSite ? "This world is currently offline. Re-publish to bring it back at its existing link." : "Not published yet."}</p>
            )}
          </section>
        )}

        {canManage && tab === "settings" && (
          <section className="panel">
            <div className="section-heading">
              <div>
                <h2>{t("Theme", "Тема кампании")}</h2>
                <p className="muted">{t("Campaign colors, font and banner are stored in campaign.yaml.", "Цвета, шрифт и баннер кампании сохраняются в campaign.yaml.")}</p>
              </div>
            </div>
            <form onSubmit={saveTheme} className="theme-form">
              <div className="theme-fields">
                <label>{t("Theme preset", "Стиль")}<select name="preset" defaultValue={theme.preset || themePresetForGame(campaign.gameType)} key={`p-${theme.preset || ""}`}>
                  {themePresetNames.map((preset) => <option key={preset || "base"} value={preset}>{themePresetLabels[preset]}</option>)}
                </select></label>
                <label>{t("Accent (gold)", "Основной акцент")}<input type="color" name="accent" defaultValue={theme.accent || defaultAccent} key={`a-${theme.accent || ""}`} /></label>
                <label>{t("Secondary (purple)", "Второй акцент")}<input type="color" name="accent2" defaultValue={theme.accent2 || defaultAccent2} key={`a2-${theme.accent2 || ""}`} /></label>
                <label>{t("Display font", "Шрифт заголовков")}<select name="displayFont" defaultValue={theme.displayFont || "Fraunces"} key={`f-${theme.displayFont || ""}`}>{themeFontNames.map((font) => <option key={font} value={font}>{font}</option>)}</select></label>
                <label>{t("Banner image", "Баннер")}<select name="banner" defaultValue={theme.banner || ""} key={`b-${theme.banner || ""}`}>
                  <option value="">{t("None", "Нет")}</option>
                  {media.filter((item) => item.mediaType === "image").map((item) => {
                    const rel = item.path.replace(/^wiki\/media\//, "");
                    return <option key={item.path} value={rel}>{item.name}</option>;
                  })}
                </select></label>
                <label>{t("Logo image", "Логотип")}<select name="logo" defaultValue={theme.logo || ""} key={`l-${theme.logo || ""}`}>
                  <option value="">{t("None", "Нет")}</option>
                  {media.filter((item) => item.mediaType === "image").map((item) => {
                    const rel = item.path.replace(/^wiki\/media\//, "");
                    return <option key={item.path} value={rel}>{item.name}</option>;
                  })}
                </select></label>
              </div>
              <div className="member-actions">
                <button type="submit">{t("Save theme", "Сохранить тему")}</button>
              </div>
            </form>
          </section>
        )}

        {canManage && tab === "settings" && (
          <section className="panel">
            <div className="section-heading">
              <div>
                <h2>{t("Categories", "Категории")}</h2>
                <p className="muted">{t("Edit category names in campaign.yaml. Custom names are shared across languages.", "Измените названия категорий в campaign.yaml. Ваши названия одинаковы для всех языков.")}</p>
              </div>
              <div className="member-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setCampaignCategories((current) => [...current, { id: `custom_${current.length + 1}`, label: t("New category", "Новая категория") }])}
                >
                  {t("Add category", "Добавить категорию")}
                </button>
              </div>
            </div>
            <form onSubmit={saveCategories} className="category-form">
              <div className="category-editor-list">
                {campaignCategories.map((category, index) => (
                  <div className="category-editor-row" key={`${category.id}-${index}`}>
                    <label>
                      {t("Label", "Название")}
                      <input
                        value={category.label}
                        onChange={(event) => setCampaignCategories((current) => current.map((item, i) => i === index ? { ...item, label: event.target.value } : item))}
                      />
                    </label>
                    <label>
                      ID
                      <input
                        value={category.id}
                        onChange={(event) => setCampaignCategories((current) => current.map((item, i) => i === index ? { ...item, id: categoryIdInput(event.target.value) } : item))}
                      />
                    </label>
                    <button
                      type="button"
                      className="secondary danger"
                      disabled={campaignCategories.length <= 1}
                      onClick={() => setCampaignCategories((current) => current.filter((_, i) => i !== index))}
                    >
                      {t("Remove", "Удалить")}
                    </button>
                  </div>
                ))}
              </div>
              <div className="member-actions">
                <button type="submit">{t("Save categories", "Сохранить категории")}</button>
              </div>
            </form>
          </section>
        )}

        {canManage && tab === "settings" && (
          <section className="panel">
            <div className="section-heading">
              <div>
                <h2>{t("Repo validation", "Проверка хранилища")}</h2>
                <p className="muted">{t("Checks the required campaign files and folders.", "Проверка обязательных файлов и папок кампании.")}</p>
              </div>
              <div className="member-actions">
                <MaintenanceMenu actions={[
                  { label: t("Rebuild search", "Перестроить поиск"), kind: "index", run: rebuildIndex },
                  { label: t("Sync now", "Синхронизировать"), kind: "sync", run: syncNow },
                  ...(campaign.role === "owner" ? [{ label: t("Repair indexes", "Восстановить индексы"), kind: "repair" as const, run: repairIndexes }] : []),
                  { label: t("Repair structure", "Восстановить структуру"), kind: "repair", run: repairRepo }
                ]} />
              </div>
            </div>
            <div className="validation-list">
              {validation?.checks.map((check) => (
                <article key={check.path} className={`validation-row ${check.ok ? "ok" : "needs-work"}`}>
                  <div>
                    <strong>{check.label}</strong>
                    <span>{check.path}</span>
                  </div>
                  <code>
                    {check.status}
                    {check.status !== "ok" && check.expectedType ? ` expected ${check.expectedType}` : ""}
                    {check.status !== "ok" && check.actualType ? `, found ${check.actualType}` : ""}
                  </code>
                  {check.error && <p className="error">{check.error}</p>}
                </article>
              ))}
              {!validation && <p className="muted">{t("Validation unavailable.", "Проверка недоступна.")}</p>}
            </div>
          </section>
        )}

        {campaign.role === "owner" && tab === "settings" && (
          <section className="panel">
            <h2>{t("Setup instructions", "Инструкции по настройке")}</h2>
            <textarea readOnly rows={10} value={setup} />
            <button onClick={() => navigator.clipboard.writeText(setup)}>{t("Copy setup instructions", "Скопировать инструкции")}</button>
          </section>
        )}
      </div>
      {message && <p className="toast" role="status">{message}</p>}
    </section>
  );
}
