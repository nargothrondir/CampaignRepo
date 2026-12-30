export type Translate = (english: string, russian: string) => string;
export type Campaign = { id: number; name: string; gameType: string; storageBackend: string; role: string };
export type Person = {
  id?: number; userId?: number; name: string; email: string; groups?: string;
  role?: string; disabled?: boolean; isAdmin?: boolean; mustChangePassword?: boolean;
};
export type Invite = {
  id: number; token: string; role: string; createdByName: string;
  createdAt: string; revokedAt: string | null; acceptedAt: string | null;
};
export type Fields = {
  name: string; category: string; summary?: string; visibility?: string;
  playerId?: string; playerName?: string; playerDescription?: string; hidePortraitFromPlayers?: boolean;
  relationships?: {target:string; type:string; label?:string}[];
  knownToPlayers?: boolean; keyLinks?: string[]; approvalStatus?: string; tags?: string[]; aliases?: string[];
};
export type ArticleData = { slug: string; body: string; frontmatter: Fields };
export type WikiPage = ArticleData & { sha?: string; path?: string };
export type WikiVisit = { key:string; slug:string; fromCatalog:boolean; query:string; category:string };
export type Snapshot = { pages: WikiPage[]; templates: (WikiPage & {sha: string; path: string})[]; gameType?: string };
export type DossierPath = `campaigns/${string}/pages/${string}`;
export type BoardPath = `campaigns/${string}/investigation`;
