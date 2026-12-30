import { CampaignFrame, UiText } from "@/app/components/app-bar";
import type { CSSProperties } from "react";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { loadCampaignCategories } from "@/lib/categories";
import { loadCampaignTheme } from "@/lib/public-site";
import { themeToCssVars } from "@/lib/theme";
import { gamePackLogos, darkPlatePacks } from "@/lib/game-pack-branding";
import CampaignClient from "./workspace-client";

function themeLogoSrc(campaignId: number, logo?: string) {
  if (!logo) return "";
  if (/^https?:\/\//i.test(logo)) return logo;
  const clean = logo.replace(/^\/?wiki\/media\//, "");
  return `/campaign-media/${campaignId}/${clean.split("/").map(encodeURIComponent).join("/")}`;
}

export default async function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) redirect("/dashboard");
  if (campaign.role === "player") redirect(`/campaigns/${campaign.id}/player`);
  const [theme, categories] = await Promise.all([
    loadCampaignTheme(campaign, user.githubToken),
    loadCampaignCategories(campaign, user.githubToken)
  ]);
  const themeVars = themeToCssVars(theme) as CSSProperties;
  const logoSrc = themeLogoSrc(campaign.id, theme.logo);
  const packLogo = gamePackLogos[campaign.gameType];
  const packPlateClass = darkPlatePacks.has(campaign.gameType) ? " repo-logo-plate-dark" : "";
  return (
    <CampaignFrame id={campaign.id} name={campaign.name} role={campaign.role} preset={theme.preset} themeVars={themeVars}>
      <header className="topbar ux-title">
        <div>
          <div className="campaign-meta-row">
            {packLogo && (
              // eslint-disable-next-line @next/next/no-img-element
              <span className={`repo-logo-plate campaign-pack-mark${packPlateClass}`}><img src={packLogo} alt="" /></span>
            )}
            <span>{campaign.gameType}</span>
          </div>
          <h1>{logoSrc ? <img className="campaign-title-logo" src={logoSrc} alt={campaign.name} /> : campaign.name}</h1>
        </div>
        {campaign.storageBackend === "github" && <a className="button secondary" href={`https://github.com/${campaign.owner}/${campaign.repo}`}><UiText en="Open GitHub" ru="Открыть GitHub" /></a>}
      </header>
      <CampaignClient campaign={campaign} categories={categories} />
    </CampaignFrame>
  );
}
