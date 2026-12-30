import type { CampaignRole } from "./types";
import type { Locale } from "./ui-locale";

export const sections = {
  campaign: { en: "Campaign", ru: "Кампания" },
  play: { en: "Play", ru: "Игра" },
  tools: { en: "Tools", ru: "Инструменты" }
};

// Only explicit player destinations are shared. HTTP authorization stays on the server.
const destinations = [
  ["wiki", "campaign", "Wiki", "Вики"],
  ["overview", "campaign", "Overview", "Обзор"],
  ["player", "campaign", "Player portal", "Портал игрока"],
  ["graph", "campaign", "Graph", "Граф"],
  ["family", "campaign", "Family tree", "Родословная"],
  ["maps", "campaign", "Maps", "Карты"],
  ["sessions", "play", "Sessions", "Сессии"],
  ["calendar", "play", "Calendar", "Календарь"],
  ["quests", "play", "Quests", "Задания"],
  ["boards", "play", "Boards", "Доски"],
  ["manuscripts", "tools", "Manuscripts", "Рукописи"],
  ["lexicon", "tools", "Lexicon", "Словарь"],
  ["generate", "tools", "Generate", "Генератор"],
  ["organize", "tools", "Organize", "Организация"],
  ["health", "tools", "Health", "Диагностика"],
  ["admin", "tools", "GM admin", "Управление"]
] as const;

export type NavKey = typeof destinations[number][0];
export type NavLink = {
  key: NavKey;
  section: keyof typeof sections;
  label: string;
  href: string;
  active: boolean;
  tab: boolean;
};

export function campaignNavigation(id: number, role: CampaignRole | undefined, pathname: string, locale: Locale): NavLink[] {
  if (!Number.isSafeInteger(id) || id < 1 || !(role === "owner" || role === "gm" || role === "player")) return [];
  const base = `/campaigns/${id}`;
  const player = role === "player";
  const segment = pathname.startsWith(base + "/") ? pathname.slice(base.length + 1).split("/")[0] : null;
  const active = pathname === base || segment === "" || segment === "pages" ? (player ? "player" : "wiki") : segment;

  return destinations
    .filter(([key]) => !player || key === "player" || key === "graph")
    .map(([key, section, en, ru]) => ({
      key, section, label: player && key === "graph" ? (locale === "ru" ? "Расследование" : "Board") : locale === "ru" ? ru : en,
      href: key === "wiki" ? base : `${base}/${key}`,
      active: key === active,
      tab: player || key === "wiki" || key === "graph" || key === "sessions"
    }));
}
