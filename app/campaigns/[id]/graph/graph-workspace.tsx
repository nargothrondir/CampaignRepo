"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Network, Pin } from "lucide-react";
import { usePreferences } from "@/app/components/ui-preferences";
import FocusSurface from "@/app/components/focus-surface";
import InvestigationBoard from "@/app/components/investigation-board";
import type { CampaignGraphNode } from "@/lib/types";
import GraphClient from "./graph-client";

function PlayerBoard({ id, focus }: { id: number; focus?: string }) {
  const { t } = usePreferences();
  const [nodes, setNodes] = useState<CampaignGraphNode[]>();
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    fetch(`/api/campaigns/${id}/graph?mode=player`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!Array.isArray(data.nodes)) throw new Error();
        if (!controller.signal.aborted) setNodes(data.nodes);
      }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [id, reload]);
  if (failed) return <p role="alert">{t("Cards unavailable.", "Карточки недоступны.")} <button onClick={() => setReload(n => n + 1)}>{t("Retry", "Повторить")}</button></p>;
  if (!nodes) return <p role="status">{t("Loading cards…", "Загрузка карточек…")}</p>;
  return <InvestigationBoard campaignId={id} nodes={nodes} focus={focus} />;
}

export default function GraphWorkspace({ id, manager }: { id: number; manager: boolean }) {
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
    {board ? <PlayerBoard key={id} id={id} focus={query.get("focus") ?? undefined} /> : <GraphClient key={id} campaignId={id} canManage />}
  </FocusSurface>;
}
