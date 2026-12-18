import type { Campaign, CampaignRole, User } from "./types";

export function clientCampaign(campaign: Campaign): Campaign {
  if (campaign.role !== "player") return campaign;
  const { id, name, gameType, role, createdAt, storageBackend } = campaign;
  return { id, name, gameType, role, createdAt, storageBackend, userId: 0, owner: "", repo: "", branch: "" };
}

export function clientUser(user: User) {
  const { id, name, email, isAdmin, disabled, mustChangePassword, createdAt } = user;
  return { id, name, email, isAdmin, disabled, mustChangePassword, createdAt };
}

export function mayManageMember(actor: CampaignRole | null, target: CampaignRole | null, next?: CampaignRole) {
  if (!actor || actor === "player" || target === "owner" || next === "owner") return false;
  return actor === "owner" || (target !== "gm" && next !== "gm");
}

// Default deny for new HTTP surfaces. Only routes with a player projection belong here.
export function playerRoute(path: string, method: string, api: boolean) {
  if (api && path === "investigation") return ["GET", "HEAD", "POST", "PUT", "DELETE"].includes(method);
  if (method !== "GET" && method !== "HEAD") return false;
  if (!api) return /^(?:|player|graph|pages\/[^/]+)$/.test(path);
  return /^(?:pages(?:\/[^/]+)?|graph|quests|media\/.+)$/.test(path) && path !== "pages/bulk";
}
