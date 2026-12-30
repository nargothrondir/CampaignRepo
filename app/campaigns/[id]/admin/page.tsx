import { CampaignFrame, UiText } from "@/app/components/app-bar";
import type { CSSProperties } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getCampaign, getForkProposalsForSource, getPublicSlugForCampaign } from "@/lib/db";
import { loadCampaignTheme } from "@/lib/public-site";
import { themeToCssVars } from "@/lib/theme";
import AdminClient from "./admin-client";

export default async function AdminPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) redirect("/dashboard");
  if (campaign.role !== "owner" && campaign.role !== "gm") redirect(`/campaigns/${campaign.id}`);
  const theme = await loadCampaignTheme(campaign, user.githubToken);
  const themeVars = themeToCssVars(theme) as CSSProperties;
  const publicSlug = getPublicSlugForCampaign(campaign.id);
  const incomingProposals = publicSlug ? getForkProposalsForSource(publicSlug) : [];

  return (
    <CampaignFrame id={campaign.id} name={campaign.name} role={campaign.role} preset={theme.preset} themeVars={themeVars}>
      <header className="topbar">
        <div>
          <Link href={`/campaigns/${campaign.id}`} className="quiet-link">{campaign.name}</Link>
          <h1><UiText en="GM Admin" ru="Управление кампанией" /></h1>
          <p className="muted"><UiText en="Manage table access before real testing starts." ru="Участники, роли и настройки доступа." /></p>
        </div>
        {campaign.storageBackend === "github" && <a className="button secondary" href={`https://github.com/${campaign.owner}/${campaign.repo}`}><UiText en="Open GitHub" ru="Открыть GitHub" /></a>}
      </header>
      <AdminClient campaign={campaign} githubEnabled={process.env.CAMPAIGNREPO_GITHUB === "1"} publicSlug={publicSlug} incomingProposals={incomingProposals} />
    </CampaignFrame>
  );
}
