import { CampaignFrame, UiText } from "@/app/components/app-bar";
import type { CSSProperties } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { loadCampaignTheme } from "@/lib/public-site";
import { themeToCssVars } from "@/lib/theme";
import MapsClient from "./maps-client";

export default async function MapsPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) redirect("/dashboard");
  if (campaign.role !== "owner" && campaign.role !== "gm") redirect(`/campaigns/${campaign.id}`);
  const theme = await loadCampaignTheme(campaign, user.githubToken);
  const themeVars = themeToCssVars(theme) as CSSProperties;

  return (
    <CampaignFrame id={campaign.id} name={campaign.name} role={campaign.role} preset={theme.preset} themeVars={themeVars}>
      <header className="topbar">
        <div>
          <Link href={`/campaigns/${campaign.id}`} className="quiet-link">{campaign.name}</Link>
          <h1><UiText en="Maps" ru="Карты" /></h1>
          <p className="muted"><UiText en="Pin pages to map images — click a pin to open its article." ru="Отмечайте места на карте и открывайте связанные с ними страницы." /></p>
        </div>
        <Link className="button secondary" href={`/campaigns/${campaign.id}`}><UiText en="Back to campaign" ru="К кампании" /></Link>
      </header>
      <MapsClient campaign={campaign} />
    </CampaignFrame>
  );
}
