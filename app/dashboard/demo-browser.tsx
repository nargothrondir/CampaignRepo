"use client";

import { categoryLabel } from "@/lib/ui-category";

import { useEffect, useState, type SyntheticEvent } from "react";
import { usePreferences } from "@/app/components/ui-preferences";
import { GameOptions } from "./game-options";
import { demoKitFor, demoPagesFor } from "@/lib/demo-data";
import type { GameType } from "@/lib/types";

const OPEN_KEY = "cr-demo-browser-open";

/**
 * Collapsible dashboard panel for browsing each game system's demo content
 * without creating a campaign. The same pages are what a campaign seeds on
 * opt-in. Remember an explicit choice to expand the panel.
 */
export default function DemoBrowser() {
  const { t, locale } = usePreferences();
  const [game, setGame] = useState<GameType>("Dungeons & Dragons");
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
    try { setOpen(localStorage.getItem(OPEN_KEY) === "open"); } catch { /* Start collapsed. */ }
  }, []);

  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    const next = event.currentTarget.open;
    setOpen(next);
    try { localStorage.setItem(OPEN_KEY, next ? "open" : "closed"); } catch { /* ignore */ }
  };

  const pages = demoPagesFor(game);
  const kit = demoKitFor(game);
  const sheetBrief = kit.sheetBrief;
  const status = {
    "first-pass": t("Draft", "Черновик"),
    "needs-reference": t("Needs review", "Нужна проверка"),
    "ready-for-polish": t("In revision", "На доработке"),
    base: t("Basic", "Базовый")
  }[kit.researchStatus || "base"];

  return (
    <section className="dashboard-grid dashboard-grid-single">
      <details className="panel dashboard-toggle-panel" open={ready && open} onToggle={onToggle}>
        <summary>
          <span>{t("Demo library", "Библиотека примеров")}</span>
          <small>{t("Preview example content per game", "Примеры по игровым системам")}</small>
        </summary>
        <div className="dashboard-toggle-body demo-browser">
          <label>
            {t("Game system", "Игровая система")}
            <select value={game} onChange={(event) => setGame(event.target.value as GameType)}>
              <GameOptions />
            </select>
          </label>
          <div className="demo-research-summary">
            <span className="demo-research-status">{status}</span>
            <p className="muted create-page-hint">{t("You can add these example pages from your campaign workspace.", "Эти страницы можно добавить из рабочей области кампании.")}</p>
          </div>
          {sheetBrief && (
            <details className="demo-sheet-brief">
              <summary>{t("Sheet direction", "Макет листа персонажа")}</summary>
              <p lang="en">{sheetBrief.layoutDirection}</p>
              <div className="demo-brief-columns">
                <div>
                  <h4>{t("Fields", "Поля")}</h4>
                  <ul lang="en">{sheetBrief.fieldGroups.map((field) => <li key={field}>{field}</li>)}</ul>
                </div>
                <div>
                  <h4>{t("Visual notes", "Оформление")}</h4>
                  <ul lang="en">{sheetBrief.visualNotes.map((note) => <li key={note}>{note}</li>)}</ul>
                </div>
              </div>
            </details>
          )}
          <div className="demo-preview-grid">
            {pages.map((page) => (
              <details key={page.slug} className="demo-preview-card">
                <summary>
                  <strong lang="en">{page.name}</strong>
                  <span className="demo-preview-cat">{categoryLabel(page.category, locale)}{page.visibility === "gm" ? t(" · GM", " · Мастер") : ""}</span>
                </summary>
                <p lang="en" className="muted">{page.summary}</p>
              </details>
            ))}
          </div>
        </div>
      </details>
    </section>
  );
}
