"use client";

import { categoryLabel } from "@/lib/ui-category";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Lock } from "lucide-react";
import type { ReviewItem } from "@/lib/reviews";
import type { AiConfig, ApiToken, Campaign, User } from "@/lib/types";
import { usePreferences } from "@/app/components/ui-preferences";
import { formatCount } from "@/lib/ui-locale";
import { GameOptions } from "./game-options";
import { darkPlatePacks, gamePackLogos } from "@/lib/game-pack-branding";
import DemoBrowser from "./demo-browser";

type DashboardPanelState = {
  github: boolean;
  build: boolean;
  ai: boolean;
  mcp: boolean;
};

function defaultPanelState(githubConnected: boolean, repoCount: number): DashboardPanelState {
  return {
    github: false,
    build: !githubConnected && repoCount === 0,
    ai: false,
    mcp: false
  };
}

function orderCampaigns(campaigns: Campaign[], savedOrder: number[]): Campaign[] {
  if (!savedOrder.length) return campaigns;
  const rank = new Map(savedOrder.map((id, index) => [id, index]));
  return [...campaigns].sort((a, b) => {
    const aRank = rank.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const bRank = rank.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return aRank - bRank;
  });
}

export default function DashboardClient({
  user,
  campaigns,
  githubAppConfigured,
  githubConnected, isGitHubApp, githubEnabled, mcpEnabled
}: {
  user: User;
  campaigns: Campaign[];
  githubAppConfigured: boolean;
  githubConnected: boolean; isGitHubApp: boolean; githubEnabled: boolean; mcpEnabled: boolean;
}) {
  const { t, locale } = usePreferences();
  const roleLabels = { owner: t("Owner", "Владелец"), gm: t("GM", "Мастер"), player: t("Player", "Игрок") };
  const campaignMeta = (campaign: Campaign) =>
    [campaign.gameType, campaign.role && roleLabels[campaign.role]].filter(Boolean).join(" · ");
  const defaultMode: "create" | "connect" | "local" = "local";
  const repoOrderStorageKey = `campaignrepo.dashboard.repoOrder.${user.id}`;
  const panelStorageKey = `campaignrepo.dashboard.panels.${user.id}`;
  const [message, setMessage] = useState("");
  const [repos, setRepos] = useState(campaigns);
  const [mode, setMode] = useState<"create" | "connect" | "local">(defaultMode);
  const [campaignName, setCampaignName] = useState("");
  const [buildError, setBuildError] = useState("");
  const [tokens, setTokens] = useState<ApiToken[]>([]);
  const [newToken, setNewToken] = useState("");
  const [reviewGroups, setReviewGroups] = useState<{ campaignId: number; campaignName: string; reviews: ReviewItem[] }[]>([]);
  const [repoView, setRepoView] = useState<"grid" | "marquee">("grid");
  const [personalAi, setPersonalAi] = useState<AiConfig>({});
  const [aiEndpoint, setAiEndpoint] = useState("");
  const [aiModel, setAiModel] = useState("");
  const [aiKey, setAiKey] = useState("");
  const [aiSaving, setAiSaving] = useState(false);
  const [aiSavingSeconds, setAiSavingSeconds] = useState(0);
  const [aiDiscovering, setAiDiscovering] = useState(false);
  const [aiModels, setAiModels] = useState<string[]>([]);
  const [draggedRepoId, setDraggedRepoId] = useState<number | null>(null);
  const [dragOverRepoId, setDragOverRepoId] = useState<number | null>(null);
  const [expandedPanels, setExpandedPanels] = useState(() => defaultPanelState(githubConnected, campaigns.length));
  const [mcpUrl, setMcpUrl] = useState("/api/mcp");
  useEffect(() => {
    setMcpUrl(window.location.origin + "/api/mcp");
    try {
      setRepos(orderCampaigns(campaigns, JSON.parse(localStorage.getItem(repoOrderStorageKey) || "[]")));
      const saved = JSON.parse(localStorage.getItem(panelStorageKey) || "{}");
      setExpandedPanels(current => ({ ...current, ...saved }));
    } catch { /* Ignore unavailable or malformed local preferences. */ }
  }, [campaigns, repoOrderStorageKey, panelStorageKey]);
  const githubConnection = isGitHubApp ? "GitHub App" : githubConnected ? t("Manual token", "Личный токен") : t("Not connected", "Не подключено");


  const setPanelOpen = (panel: keyof typeof expandedPanels, open: boolean) => {
    setExpandedPanels((current) => {
      const next = { ...current, [panel]: open };
      try { localStorage.setItem(panelStorageKey, JSON.stringify(next)); } catch { /* ignore */ }
      return next;
    });
  };

  const persistRepoOrder = (nextRepos: Campaign[]) => {
    try { localStorage.setItem(repoOrderStorageKey, JSON.stringify(nextRepos.map((campaign) => campaign.id))); } catch { /* ignore */ }
  };

  const reorderRepo = (draggedId: number, targetId: number) => {
    if (!draggedId || draggedId === targetId) return;
    setRepos((current) => {
      const from = current.findIndex((campaign) => campaign.id === draggedId);
      const to = current.findIndex((campaign) => campaign.id === targetId);
      if (from < 0 || to < 0) return current;
      const next = [...current];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      persistRepoOrder(next);
      return next;
    });
  };

  const moveRepo = (campaignId: number, direction: -1 | 1) => {
    setRepos((current) => {
      const index = current.findIndex((campaign) => campaign.id === campaignId);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.length) return current;
      const next = [...current];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      persistRepoOrder(next);
      return next;
    });
  };

  useEffect(() => {
    if (mcpEnabled) fetch("/api/tokens")
      .then((res) => res.json())
      .then((data) => setTokens(data.tokens || []));
    fetch("/api/reviews")
      .then((res) => res.json())
      .then((data) => setReviewGroups(data.campaigns || []));
  }, [mcpEnabled]);

  useEffect(() => {
    if (!aiSaving) {
      setAiSavingSeconds(0);
      return;
    }
    const timer = window.setInterval(() => setAiSavingSeconds((seconds) => seconds + 1), 1000);
    return () => window.clearInterval(timer);
  }, [aiSaving]);

  async function mintToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = new FormData(form).get("tokenName");
    const res = await fetch("/api/tokens", { method: "POST", body: JSON.stringify({ name, campaignId: Number(new FormData(form).get("campaignId")) }) });
    const data = await res.json();
    if (res.ok) {
      setTokens(data.tokens || []);
      setNewToken(data.token?.token || "");
      form.reset();
    } else {
      setMessage(t("Could not create token.", "Не удалось создать токен."));
    }
  }

  async function revokeToken(id: number) {
    const res = await fetch("/api/tokens", { method: "DELETE", body: JSON.stringify({ id }) });
    const data = await res.json();
    if (res.ok) setTokens(data.tokens || []);
  }

  async function connectGithub(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const token = new FormData(event.currentTarget).get("token");
    const res = await fetch("/api/github/connect", { method: "POST", body: JSON.stringify({ token }) });
    const data = await res.json();
    setMessage(res.ok ? t(`Connected GitHub as ${data.login}.`, `Подключён аккаунт GitHub ${data.login}.`) : t("GitHub connection failed.", "Не удалось подключить GitHub."));
  }

  async function buildRepo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    let body: Record<string, unknown>;
    if (mode === "local") {
      body = { mode: "local", name: form.get("name"), gameType: form.get("gameType") };
    } else {
      body = { mode, name: form.get("name"), owner: form.get("owner") || undefined, repo: form.get("repo"), branch: form.get("branch") || "main", gameType: form.get("gameType"), private: true };
    }
    const res = await fetch("/api/campaigns", { method: "POST", body: JSON.stringify(body) });
    const data = await res.json();
    if (res.ok) window.location.href = `/campaigns/${data.campaign.id}`;
    else if (data.error === "Invalid campaign settings.") setBuildError(t(data.error, "Проверьте название и игровую систему."));
    else if (data.error === "Connect GitHub first.") setBuildError(t(data.error, "Сначала подключите GitHub."));
    else if (mode !== "local") setBuildError(t("Check the private repository and GitHub access.", "Проверьте закрытый репозиторий и доступ к GitHub."));
    else setBuildError(t("Could not initialize campaign storage.", "Не удалось создать хранилище кампании."));
  }

  async function removeRepo(id: number, name: string) {
    if (!confirm(t(
      `Disconnect “${name}” for everyone? Memberships, tokens and sharing links will be deleted. Campaign files will remain on disk or in GitHub.`,
      `Отключить «${name}» для всех? Состав участников, токены и ссылки общего доступа будут удалены. Файлы останутся на диске или в GitHub.`
    ))) return;
    const res = await fetch("/api/campaigns", { method: "DELETE", body: JSON.stringify({ id }) });
    const data = await res.json();
    if (res.ok) {
      setRepos((current) => {
        const next = current.filter((campaign) => campaign.id !== id);
        persistRepoOrder(next);
        return next;
      });
      setMessage(t(`Disconnected ${name}.`, `Кампания «${name}» отключена.`));
    } else {
      setMessage(data.error === "Resolve pending edits and conflicts before disconnecting."
        ? t(data.error, "Сохраните изменения и устраните конфликты перед отключением.")
        : t("Could not disconnect campaign.", "Не удалось отключить кампанию."));
    }
  }

  async function savePersonalAi(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAiSaving(true);
    const res = await fetch("/api/ai-settings", {
      method: "PUT",
      body: JSON.stringify({ endpoint: aiEndpoint, model: aiModel, apiKey: aiKey })
    });
    const data = await res.json();
    setAiSaving(false);
    if (res.ok) {
      setPersonalAi(data.config || {});
      setAiKey(data.config?.apiKey || "");
      setMessage("Personal AI endpoint tested and saved.");
      setPanelOpen("ai", false);
    } else {
      setMessage(data.error || "Could not save personal AI endpoint.");
    }
  }

  async function discoverAiModels() {
    if (!aiEndpoint.trim()) {
      setMessage("Enter an AI address first.");
      return;
    }
    setAiDiscovering(true);
    setAiModels([]);
    const params = new URLSearchParams({ endpoint: aiEndpoint });
    if (aiKey && !aiKey.startsWith("••")) params.set("apiKey", aiKey);
    const res = await fetch(`/api/ai-settings/models?${params.toString()}`);
    const data = await res.json();
    setAiDiscovering(false);
    if (res.ok) {
      setAiEndpoint(data.endpoint || aiEndpoint);
      setAiModels(data.models || []);
      if (!aiModel && data.models?.[0]) setAiModel(data.models[0]);
      setMessage(data.models?.length ? `Found ${data.models.length} local model${data.models.length === 1 ? "" : "s"}.` : "No models were reported by that endpoint.");
    } else {
      setMessage(data.error || "Could not find models at that address.");
    }
  }

  return (
    <>
      <section className="band repos-band">
        <div className="repos-band-head">
          <h2>{repos.length ? t("Your library", "Библиотека") : t("Get started", "С чего начать")}</h2>
          {repos.length > 0 && (
            <div className="segmented">
              <button type="button" className={repoView === "grid" ? "active" : ""} onClick={() => setRepoView("grid")} title={t("Grid view", "Сетка")} aria-pressed={repoView === "grid"}>{t("Grid", "Сетка")}</button>
              <button type="button" className={repoView === "marquee" ? "active" : ""} onClick={() => setRepoView("marquee")} title={t("Marquee view", "Карусель")} aria-pressed={repoView === "marquee"}>{t("Marquee", "Карусель")}</button>
            </div>
          )}
        </div>
        {repoView === "marquee" && repos.length > 0 ? (
          <div className="repo-marquee">
            <div className="repo-marquee-track">
              {[...repos, ...repos].map((campaign, i) => {
                const logo = gamePackLogos[campaign.gameType];
                const plateClass = darkPlatePacks.has(campaign.gameType) ? " repo-logo-plate-dark" : "";
                return (
                  <div className="campaign-card" key={`${campaign.id}-${i}`}>
                    <Link className="campaign-card-link" href={`/campaigns/${campaign.id}${campaign.role === "player" ? "/player" : ""}`}>
                      <div className="campaign-card-logo">
                        {logo ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <span className={`repo-logo-plate${plateClass}`}><img src={logo} alt="" /></span>
                        ) : (
                          <span className="repo-logo-plate repo-logo-initial" aria-hidden>{campaign.gameType.charAt(0).toUpperCase()}</span>
                        )}
                      </div>
                      <p className="campaign-card-name">{campaign.name}</p>
                      <small className="campaign-card-meta">{campaignMeta(campaign)}</small>
                    </Link>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
        <div className="repo-grid">
          {repos.map((campaign, index) => {
            const logo = gamePackLogos[campaign.gameType];
            const plateClass = darkPlatePacks.has(campaign.gameType) ? " repo-logo-plate-dark" : "";
            return (
              <div
                className={`campaign-card${draggedRepoId === campaign.id ? " dragging" : ""}${dragOverRepoId === campaign.id ? " drag-over" : ""}`}
                key={campaign.id}
                draggable
                onDragStart={(event) => {
                  setDraggedRepoId(campaign.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", String(campaign.id));
                }}
                onDragEnter={() => setDragOverRepoId(campaign.id)}
                onDragOver={(event) => {
                  if (draggedRepoId !== campaign.id) event.preventDefault();
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const draggedId = Number(event.dataTransfer.getData("text/plain") || draggedRepoId);
                  reorderRepo(draggedId, campaign.id);
                  setDraggedRepoId(null);
                  setDragOverRepoId(null);
                }}
                onDragEnd={() => {
                  setDraggedRepoId(null);
                  setDragOverRepoId(null);
                }}
                title={t("Drag to reorder", "Перетащите для изменения порядка")}
              >
                {repos.length > 1 && <div role="group" className="campaign-card-reorder" aria-label={t(`Reorder ${campaign.name}`, `Изменить порядок для «${campaign.name}»`)}>
                  <button
                    type="button"
                    onClick={() => moveRepo(campaign.id, -1)}
                    disabled={index === 0}
                    aria-label={t(`Move ${campaign.name} earlier`, `Переместить «${campaign.name}» назад`)}
                    title={t("Move earlier", "Переместить назад")}
                  >
                    <ArrowLeft size={14} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveRepo(campaign.id, 1)}
                    disabled={index === repos.length - 1}
                    aria-label={t(`Move ${campaign.name} later`, `Переместить «${campaign.name}» вперёд`)}
                    title={t("Move later", "Переместить вперёд")}
                  >
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>}
                <Link className="campaign-card-link" href={`/campaigns/${campaign.id}${campaign.role === "player" ? "/player" : ""}`}>
                  <div className="campaign-card-logo">
                    {logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <span className={`repo-logo-plate${plateClass}`}><img src={logo} alt="" /></span>
                    ) : (
                      <span className="repo-logo-plate repo-logo-initial" aria-hidden>{campaign.gameType.charAt(0).toUpperCase()}</span>
                    )}
                  </div>
                  <p className="campaign-card-name">{campaign.name}</p>
                  <small className="campaign-card-meta">{campaignMeta(campaign)}</small>
                </Link>
                {campaign.role === "owner" && (
                  <button type="button" className="campaign-card-remove" onClick={() => removeRepo(campaign.id, campaign.name)} aria-label={t(`Remove ${campaign.name}`, `Отключить «${campaign.name}»`)}>✕</button>
                )}
              </div>
            );
          })}
          {!repos.length && (
            <p className="muted">
              {t("Create a campaign below or ask your GM for an invitation.", "Создайте кампанию ниже или попросите у мастера приглашение.")}
            </p>
          )}
        </div>
        )}
      </section>

      <section className="dashboard-grid dashboard-grid-single">
        <details className="panel dashboard-toggle-panel" open={expandedPanels.build} onToggle={(event) => setPanelOpen("build", event.currentTarget.open)}>
          <summary>
            <span>{t("New campaign", "Новая кампания")}</span>
            <small>{mode === "local" ? t("Local folder", "Локальная папка") : mode === "create" ? t("GitHub (new)", "GitHub (создать)") : t("GitHub (connect)", "GitHub (подключить)")}</small>
          </summary>
          <div className="dashboard-toggle-body">
            <p className="muted">{t("You own campaigns you create. Your role in other campaigns stays the same.", "Вы станете владельцем новой кампании. Ваши роли в других кампаниях не изменятся.")}</p>
            <form onSubmit={buildRepo} className="stack" style={{ marginTop: 4 }}>
              <label>{t("Campaign name", "Название кампании")}<input name="name" maxLength={200} required placeholder={t("The Lantern File", "Тайна старого фонаря")} value={campaignName} onChange={(e) => setCampaignName(e.target.value)} /></label>
              <label>{t("Game system", "Игровая система")}<select name="gameType"><GameOptions /></select></label>
              {githubEnabled && <details onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open && mode === "local") setBuildError(""); }}>
                <summary style={{ cursor: "pointer", fontSize: "12px", color: "var(--muted)", padding: "4px 0" }}>{t("Advanced options", "Дополнительно")}</summary>
                <div className="stack" style={{ marginTop: 8, paddingLeft: 4 }}>
                  <p className="muted" style={{ fontSize: "12px", margin: "0 0 8px" }}>{t("Storage: choose where campaign files live.", "Выберите хранилище файлов кампании.")}</p>
                  <div className="segmented" style={{ marginBottom: 8 }}>
                    <button type="button" className={mode === "local" ? "active" : ""} onClick={() => { setMode("local"); setBuildError(""); }}>{t("Local folder", "Локальная папка")}</button>
                    <button
                      type="button"
                      className={mode === "create" ? "active" : ""}
                      disabled={isGitHubApp}
                      title={isGitHubApp ? t("Creating a repository requires a manual token", "Для создания репозитория нужен личный токен") : undefined}
                      onClick={() => { setMode("create"); setBuildError(""); }}
                    >
                      {isGitHubApp && <Lock size={11} aria-hidden style={{ marginRight: 5 }} />}{t("GitHub (new repo)", "GitHub (новый репозиторий)")}
                    </button>
                    <button type="button" className={mode === "connect" ? "active" : ""} onClick={() => { setMode("connect"); setBuildError(""); }}>{t("GitHub (connect)", "GitHub (подключить)")}</button>
                  </div>
                  {isGitHubApp && mode !== "local" && (
                    <div className="setup-callout callout-warn">
                      <strong><Lock size={13} aria-hidden style={{ marginRight: 6, verticalAlign: "-2px" }} />{t("Creating new repos is locked", "Создание репозиториев недоступно")}</strong>
                      <span>{t("Create the repository at", "Создайте репозиторий на")} <a href="https://github.com/new" target="_blank" rel="noreferrer">github.com/new</a> {t("then select", "и выберите")} <button type="button" className="linklike" onClick={() => { setMode("connect"); setBuildError(""); }}>{t("Connect existing", "Подключить существующий")}</button>.</span>
                    </div>
                  )}
                  {(mode === "create" || mode === "connect") && !githubConnected && (
                    <div className="setup-callout callout-warn">
                      <strong>{t("GitHub not connected", "GitHub не подключён")}</strong>
                      <span>{t("Connect GitHub below or choose", "Подключите GitHub ниже или выберите")} <button type="button" className="linklike" onClick={() => { setMode("local"); setBuildError(""); }}>{t("Local folder", "Локальная папка")}</button>.</span>
                    </div>
                  )}
                  {mode === "connect" && <label>{t("Owner", "Владелец")}<input name="owner" placeholder={t("owner (optional if pasting URL)", "Владелец (необязательно при вводе URL)")} /></label>}
                  {mode !== "local" && <label>{mode === "connect" ? t("Repo name or URL", "Название или URL репозитория") : t("Repo name", "Название репозитория")}<input name="repo" required placeholder={mode === "connect" ? t("campaign-wiki or https://github.com/owner/campaign-wiki", "campaign-wiki или https://github.com/owner/campaign-wiki") : "lantern-campaign"} /></label>}
                  {mode !== "local" && <label>{t("Branch", "Ветка")}<input name="branch" defaultValue="main" /></label>}
                  {mode === "create" && <label className="check"><input type="checkbox" name="private" defaultChecked disabled /> {t("Private repository", "Закрытый репозиторий")}</label>}
                </div>
              </details>}
              <button disabled={isGitHubApp && mode === "create"}>
                {mode === "create" ? t("Create and initialize", "Создать и настроить") : mode === "local" ? t("Create campaign", "Создать кампанию") : t("Connect and initialize", "Подключить и настроить")}
              </button>
              {buildError && <p role="alert" className="error">{buildError}</p>}
            </form>
          </div>
        </details>
      </section>

      <DemoBrowser />

      {githubEnabled && <section className="dashboard-grid dashboard-grid-two">
        <details className="panel dashboard-toggle-panel" open={expandedPanels.github} onToggle={(event) => setPanelOpen("github", event.currentTarget.open)}>
          <summary>
            <span>{t("GitHub connection", "Подключение GitHub")}</span>
            <small>{githubConnected ? githubConnection : t("Connect access", "Подключить")}</small>
          </summary>
          <div className="dashboard-toggle-body">
            {githubConnected ? (
              <div className="connection-status">
                <strong>{t("Currently connected", "Подключено")}</strong>
                <small>{githubConnection} · {user.email}</small>
              </div>
            ) : (
              <p className="muted">{user.email} · {t("GitHub disconnected", "GitHub не подключён")}</p>
            )}
            {!githubConnected && (
              githubAppConfigured ? (
                <div className="stack">
                  <p className="muted">{t("Install the GitHub App on the repos CampaignRepo can manage. This avoids storing a personal SSH key or broad personal token.", "Установите GitHub App только для нужных репозиториев. Личный ключ SSH или токен с широкими правами не потребуется.")}</p>
                  <a className="button" href="/api/github/app/start">{t("Install GitHub App access", "Установить GitHub App")}</a>
                </div>
              ) : (
                <div className="setup-callout">
                  <strong>{t("Connect GitHub with a GitHub App.", "Подключите GitHub через GitHub App.")}</strong>
                  <span>{t("This creates a CampaignRepo GitHub App, stores its generated credentials in this server, then lets you choose the repos it can access.", "Сервер создаст GitHub App для CampaignRepo и сохранит данные доступа. Вы выберете доступные репозитории.")}</span>
                  <a className="button" href="/api/github/app/manifest/start">{t("Connect GitHub", "Подключить GitHub")}</a>
                </div>
              )
            )}
            <details className="troubleshooting">
              <summary>{t("Connection troubleshooting", "Проблемы с подключением")}</summary>
              {githubAppConfigured ? (
                <a className="button secondary" href="/api/github/app/start">{t("Install or update GitHub App access", "Настроить или обновить доступ GitHub App")}</a>
              ) : (
                <a className="button secondary" href="/api/github/app/manifest/start">{t("Rebuild GitHub App connection", "Создать подключение GitHub App заново")}</a>
              )}
              <form onSubmit={connectGithub} className="stack">
                <label>{t("Manual GitHub token fallback", "Резервный токен GitHub")}<input name="token" type="password" placeholder="github_pat_..." /></label>
                <button>{t("Connect token", "Подключить токен")}</button>
              </form>
              <p className="muted">{t("Token needs repository contents read/write access. Use this only for testing, repo creation, or repairing the GitHub App connection.", "Токену нужны права на чтение и запись содержимого репозитория. Используйте только для тестов, создания репозитория или восстановления подключения GitHub App.")}</p>
              <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t("Create token instead", "Создать токен")}</a>
            </details>
          </div>
        </details>
      </section>}

      {mcpEnabled && <section className="dashboard-grid dashboard-grid-single">
        <details className="panel dashboard-toggle-panel" open={expandedPanels.mcp} onToggle={(event) => setPanelOpen("mcp", event.currentTarget.open)}>
          <summary>
            <span>{t("MCP access tokens", "Токены доступа MCP")}</span>
            <small>{formatCount(locale, tokens.length, { en: ["token", "tokens"], ru: ["токен", "токена", "токенов"] })}</small>
          </summary>
          <div className="dashboard-toggle-body">
            <p className="muted">{t("MCP server", "Сервер MCP")} · <code>{mcpUrl}</code> · <code>Authorization: Bearer</code></p>
            <form onSubmit={mintToken} className="inline-form">
              <select aria-label={t("Campaign", "Кампания")} name="campaignId" required>{repos.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
              <input aria-label={t("Token name", "Название токена")} name="tokenName" placeholder="Claude Desktop" />
              <button>{t("Mint read-only token", "Создать токен для чтения")}</button>
            </form>
            {newToken && (
              <p className="muted">{t("Copy the token now. It appears only once.", "Скопируйте токен. Он отображается только один раз.")} <code>{newToken}</code></p>
            )}
            <div className="results">
              {tokens.map((token) => (
                <div key={token.id} className="token-row">
                  <span><strong>{token.name}</strong> · {t("Last used", "Последнее использование")} {token.lastUsedAt || t("never", "никогда")}</span>
                  <button type="button" onClick={() => revokeToken(token.id)}>{t("Revoke", "Отозвать")}</button>
                </div>
              ))}
            </div>
          </div>
        </details>
      </section>}



      {reviewGroups.length > 0 && (
        <section className="band">
          <h2>{t("Review unapproved changes", "На проверке")}</h2>
          <p className="muted">{t("AI- and import-generated pages awaiting GM approval across your campaigns.", "Страницы, созданные при импорте или с помощью ИИ, ожидают проверки мастером.")}</p>
          {reviewGroups.map((group) => (
            <div key={group.campaignId} className="review-group">
              <h3>{group.campaignName} <a href={`/campaigns/${group.campaignId}/admin`}>{t("Open review queue", "Открыть очередь проверки")}</a></h3>
              <div className="results">
                {group.reviews.map((review) => (
                  <a key={review.slug} href={`/campaigns/${group.campaignId}/pages/${review.slug}`}>
                    <strong>{review.name}</strong>
                    <span>{categoryLabel(review.category, locale)} - {review.approvalStatus === "rejected" ? t("Rejected", "Отклонено") : t("Pending", "На проверке")}{review.sourceImport ? ` - ${review.sourceImport}` : ""}</span>
                  </a>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      <details className="band instructions">
        <summary>{t("Editing files outside CampaignRepo", "Работа с файлами вне CampaignRepo")}</summary>
        <p>{t("Before editing files, ask the operator to stop the server and back up both volumes.", "Перед правкой файлов попросите администратора остановить сервер и создать резервные копии обоих томов.")}</p>
        <p>{t("Markdown pages", "Страницы Markdown")} · <code>wiki/pages/</code></p>
        <p>{t("Media", "Медиафайлы")} · <code>wiki/media/</code></p>
        <Link href="/getting-started">{t("File layout and wiki syntax", "Структура файлов и синтаксис вики")}</Link>
      </details>
      {message && <p role="status" className="toast">{message}</p>}
    </>
  );
}
