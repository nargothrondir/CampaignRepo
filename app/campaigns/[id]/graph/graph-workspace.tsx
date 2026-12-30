"use client";

import { useSearchParams } from "next/navigation";
import { Network, Pin } from "lucide-react";
import { usePreferences } from "@/app/components/ui-preferences";
import FocusSurface from "@/app/components/focus-surface";
import InvestigationBoard from "@/app/components/investigation-board";
import GraphClient from "./graph-client";

export default function GraphWorkspace({ id, manager, local }: { id: number; manager: boolean; local: boolean }) {
  const { t } = usePreferences();
  const query = useSearchParams();
  const board = !manager || query.get("board") === "1";
  function change(next: boolean) {
    if (board === next) return;
    if (document.querySelector('.case-board[data-dirty="true"]') &&
      !window.confirm(t("Discard the unsaved board entry?", "Отменить несохранённую запись на доске?"))) return;
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("board", "1");
    else url.searchParams.delete("board");
    url.searchParams.delete("focus");
    window.history.replaceState(null, "", url);
  }
  const tools = manager ? <div className="graph-modes">
    <button type="button" aria-pressed={!board} onClick={() => change(false)}><Network size={16} />{t("GM graph", "Граф мастера")}</button>
    <button type="button" aria-pressed={board} onClick={() => change(true)}><Pin size={16} />{t("Players’ board", "Доска игроков")}</button>
  </div> : <strong>{t("Shared investigation", "Общее расследование")}</strong>;
  return <FocusSurface tools={tools}>
    {board ? <InvestigationBoard local={local} key={id} campaignId={id} focus={query.get("focus") ?? undefined} /> : <GraphClient key={id} campaignId={id} canManage />}
  </FocusSurface>;
}
