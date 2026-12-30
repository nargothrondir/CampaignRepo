"use client";

import { useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { campaignIdFromPath, refreshRepository } from "@/lib/repo-refresh";
import { usePreferences } from "./ui-preferences";

export default function RepoRefreshButton() {
  const { t } = usePreferences();
  const router = useRouter();
  const [status, setStatus] = useState<"idle" | "busy" | "failed" | "done">("idle");
  const campaignId = campaignIdFromPath(usePathname() || "");
  if (!campaignId) return null;

  async function refresh() {
    if (!campaignId || status === "busy") return;
    setStatus("busy");
    try {
      await refreshRepository(campaignId);
      router.refresh();
      setStatus("done");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <div>
      <button type="button" className="repo-refresh-btn" onClick={refresh} disabled={status === "busy"} aria-busy={status === "busy"}>
        <RefreshCw size={16} aria-hidden />
        {status === "busy" ? t("Refreshing…", "Обновление…") : t("Refresh repo", "Обновить данные")}
      </button>
      <span role="status" className={status === "failed" ? "error" : "muted"}>
        {status === "failed" && t("Refresh failed.", "Не удалось обновить данные.")}
        {status === "done" && t("Content and indexes refreshed.", "Данные и индексы обновлены.")}
      </span>
    </div>
  );
}
