import { CampaignFrame, UiText } from "@/app/components/app-bar";
import type { CSSProperties } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { loadCampaignTheme } from "@/lib/public-site";
import { themeToCssVars } from "@/lib/theme";
import GraphWorkspace from "./graph-workspace";

export default async function GraphPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) redirect("/dashboard");
  const manager = campaign.role === "owner" || campaign.role === "gm";
  const theme = await loadCampaignTheme(campaign, user.githubToken);
  const themeVars = themeToCssVars(theme) as CSSProperties;
  return (
    <CampaignFrame id={campaign.id} name={campaign.name} role={campaign.role} preset={theme.preset} themeVars={themeVars}>
      <header className="topbar">
        <div>
          <Link href={`/campaigns/${campaign.id}`} className="quiet-link">{campaign.name}</Link>
          <h1><UiText en={manager ? "Connections" : "Investigation board"} ru={manager ? "Связи" : "Доска расследования"} /></h1>
          <p className="muted"><UiText en="Players build their own connections here. GMs can read all entries." ru="Игроки сами связывают улики на доске. Мастера видят все записи." /></p>
        </div>
      </header>
      <GraphWorkspace local={campaign.storageBackend === "local"} id={campaign.id} manager={manager} />
    </CampaignFrame>
  );
}
