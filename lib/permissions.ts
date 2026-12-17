import type { CampaignRole, User } from "./types";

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
  if (method !== "GET" && method !== "HEAD") return false;
  if (!api) return /^(?:|player|graph|pages\/[^/]+)$/.test(path);
  return /^(?:pages(?:\/[^/]+)?|graph|quests|media\/.+)$/.test(path) && path !== "pages/bulk";
}
