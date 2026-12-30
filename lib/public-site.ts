import YAML from "yaml";
import type { Campaign, WikiPage } from "@/lib/types";
import { themePresetForGame, categoryPresetForGame } from "@/lib/game-pack-branding";
import { getStorageAdapter } from "@/lib/storage";
import { projectPlayerPages, projectPlayerQuests, readPublicationSource } from "@/lib/player-pages";
import { parseQuest, type Quest } from "@/lib/quests";
import { sanitizeTheme, type CampaignTheme } from "@/lib/theme";

/** A standalone page has no authority to reveal any other page or asset. */
export function sanitizePlayerPage(page: WikiPage, visibleGroups?: Set<string>): WikiPage {
  const [safe] = projectPlayerPages([page], visibleGroups);
  if (!safe) throw new Error("Page unavailable");
  return safe;
}

export async function loadPublicPages(campaign: Campaign, userToken?: string | null): Promise<WikiPage[]> {
  const storage = getStorageAdapter(campaign, userToken);
  if (!storage) return [];
  return projectPlayerPages(await readPublicationSource(storage, campaign.id))
    .sort((a, b) => a.frontmatter.name.localeCompare(b.frontmatter.name));
}

/** Load public-safe quests for a published world. GM-only quest descriptions are never exposed. */
export async function loadPublicQuests(campaign: Campaign, userToken?: string | null): Promise<Quest[]> {
  const storage = getStorageAdapter(campaign, userToken);
  if (!storage) return [];
  try {
    const files = await storage.listDirectoryTextFiles("wiki/quests");
    const all = files
      .map((file) => parseQuest(file.name.replace(/\.md$/, ""), file.text ?? "", file.sha));
    return projectPlayerQuests(all, [])
      .sort((a, b) => a.frontmatter.title.localeCompare(b.frontmatter.title));
  } catch {
    return [];
  }
}

const campaignConfigPath = "wiki/campaign.yaml";

/** Read the campaign's theme block from wiki/campaign.yaml. Returns {} on any problem. */
export async function loadCampaignTheme(campaign: Campaign, userToken?: string | null): Promise<CampaignTheme> {
  const fallbackPreset = themePresetForGame(campaign.gameType);
  const storage = getStorageAdapter(campaign, userToken);
  if (!storage) return { preset: fallbackPreset };
  try {
    const file = await storage.getTextFile(campaignConfigPath);
    const parsed = YAML.parse(file.text || "") as Record<string, unknown> | null;
    const theme = sanitizeTheme(parsed?.theme);
    // Upgrade campaigns whose saved preset is just the old auto-assigned category
    // default — e.g. "fantasy" for Dark Ages: Vampire, which now has a flagship theme.
    // A GM who deliberately picked a non-category preset keeps their choice.
    const isStaleDefault = !theme.preset || theme.preset === categoryPresetForGame(campaign.gameType);
    return isStaleDefault ? { ...theme, preset: fallbackPreset } : theme;
  } catch {
    return { preset: fallbackPreset };
  }
}

/** Merge a sanitized theme into wiki/campaign.yaml, preserving other keys. */
export async function saveCampaignTheme(campaign: Campaign, theme: CampaignTheme, userToken?: string | null): Promise<CampaignTheme> {
  const storage = getStorageAdapter(campaign, userToken);
  if (!storage) throw new Error("No storage configured for this campaign.");
  let config: Record<string, unknown> = {};
  let sha: string | undefined;
  try {
    const file = await storage.getTextFile(campaignConfigPath);
    sha = file.sha;
    const parsed = YAML.parse(file.text || "") as Record<string, unknown> | null;
    if (parsed && typeof parsed === "object") config = parsed;
  } catch { /* file not found yet */ }
  const clean = sanitizeTheme(theme);
  config.theme = clean;
  await storage.putFile(campaignConfigPath, YAML.stringify(config), "CampaignRepo: update theme", sha);
  return clean;
}
