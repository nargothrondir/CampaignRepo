import type { DefaultCategory } from "@/lib/types";
import type { Locale } from "@/lib/ui-locale";

// Keep template packs out of the player bundle. The test checks these defaults against templates.ts.
const labels: Record<DefaultCategory, [en: string, ru: string]> = {
  character: ["Characters", "Персонажи"],
  npc: ["NPCs", "Неигровые персонажи"],
  organization: ["Organizations", "Организации"],
  species: ["Species", "Виды"],
  location: ["Locations", "Локации"],
  item: ["Items", "Предметы"],
  spell: ["Spells & Abilities", "Заклинания и способности"],
  religion: ["Religions & Cults", "Религии и культы"],
  vehicle: ["Vehicles & Ships", "Транспорт и корабли"],
  event: ["Events", "События"],
  lore: ["Lore", "Знания о мире"],
  game: ["Games", "Игры"]
};

export function categoryLabel(id: string, locale: Locale, configured?: string): string {
  if (!Object.hasOwn(labels, id)) return configured || id;
  const [en, ru] = labels[id as DefaultCategory];
  if (configured && configured !== en) return configured;
  return locale === "ru" ? ru : en;
}
