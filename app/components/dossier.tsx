"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { Eye, FolderOpen, LockKeyhole, Network, ScanFace } from "lucide-react";
import { pagePortrait } from "@/lib/portrait";
import type { WikiPage } from "@/lib/types";
import { usePreferences } from "./ui-preferences";

export function isPerson(page: WikiPage) {
  return page.frontmatter.category === "npc" || page.frontmatter.category === "character";
}

export function Portrait({ campaignId, page, small }: { campaignId: number; page: WikiPage; small?: boolean }) {
  const { t } = usePreferences();
  const url = pagePortrait(campaignId, page);
  const [failed, setFailed] = useState("");
  const name = page.frontmatter.name;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  const image = url && url !== failed && (
    // Native requests use the campaign media route's current session and visibility checks.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={small ? "" : name} loading={small ? "lazy" : "eager"} onError={() => setFailed(url)} />
  );
  if (small) return <i className="dossier-avatar" aria-hidden>{image || initials}</i>;
  return image
    ? <a className="dossier-photo" href={url} target="_blank" rel="noopener noreferrer" aria-label={t("View full portrait", "Открыть портрет")}>{image}</a>
    : <div className="dossier-photo dossier-fallback" aria-hidden><ScanFace size={26} />{initials}</div>;
}

export function BoardLink({ campaignId, slug }: { campaignId: number; slug: string }) {
  const { t } = usePreferences();
  return <Link className="dossier-board" href={`/campaigns/${campaignId}/graph?board=1&focus=${encodeURIComponent(slug)}`}>
    <Network size={17} aria-hidden />{t("Open on investigation board", "Открыть на доске расследования")}
  </Link>;
}

// Callers pass either a manager document or the server's player projection.
// Never mix a player rendering with fields from the editor's local draft.
export default function Dossier({ campaignId, page, manager = false, handout, children }: {
  campaignId: number; page: WikiPage; manager?: boolean; handout?: boolean; children: ReactNode;
}) {
  const { t } = usePreferences();
  const fm = page.frontmatter;
  const published = fm.visibility === "players" && fm.approvalStatus === "approved";
  const alias = manager && fm.playerName;
  return (
    <section className="dossier">
      <div className="dossier-profile">
        <Portrait campaignId={campaignId} page={page} />
        <div className="dossier-identity">
          <div className="dossier-kicker">
            <FolderOpen size={16} aria-hidden />
            {fm.category === "npc" ? t("NPC dossier", "Досье · НПС") : t("Character dossier", "Досье · Персонаж")}
            {manager && <span>{published ? <Eye size={14} aria-hidden /> : <LockKeyhole size={14} aria-hidden />}
              {published ? alias ? t("Masked", "Под другим именем") : t("Published", "Опубликовано") : t("GM only", "Только мастеру")}
            </span>}
          </div>
          <h2>{fm.name}</h2>
          {fm.summary && <p className="dossier-summary">{fm.summary}</p>}
          {(fm.aliases.length > 0 || (manager && (fm.status || fm.hidePortraitFromPlayers)) || alias) && (
            <dl>
              {alias && <><dt>{t("Player-facing name", "Имя для игроков")}</dt><dd>{alias}</dd></>}
              {manager && fm.hidePortraitFromPlayers && <><dt>{t("Portrait", "Портрет")}</dt><dd>{t("Hidden from players", "Скрыт от игроков")}</dd></>}
              {fm.aliases.length > 0 && <><dt>{t("Also known as", "Другие имена")}</dt><dd>{fm.aliases.join(" · ")}</dd></>}
              {manager && fm.status && <><dt>{t("Status", "Статус")}</dt><dd>{fm.status}</dd></>}
            </dl>
          )}
          {fm.tags.length > 0 && <ul className="dossier-tags" aria-label={t("Tags", "Метки")}>
            {fm.tags.map((tag, i) => <li key={i}>{tag}</li>)}
          </ul>}
          {!manager && !handout && <BoardLink campaignId={campaignId} slug={page.slug} />}
        </div>
      </div>
      {page.content.trim() && <div className="dossier-story">{children}</div>}
    </section>
  );
}
