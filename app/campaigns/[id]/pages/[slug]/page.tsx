import { CampaignFrame, UiText } from "@/app/components/app-bar";
import type { CSSProperties } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { clientCampaign } from "@/lib/permissions";
import { currentUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import { loadCampaignCategories } from "@/lib/categories";
import { loadCampaignTheme } from "@/lib/public-site";
import { themeToCssVars } from "@/lib/theme";
import PageEditor from "./page-editor";

export default async function WikiPage({ params }: { params: Promise<{ id: string; slug: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const { id, slug } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) redirect("/dashboard");
  const [theme, categories] = await Promise.all([
    loadCampaignTheme(campaign, user.githubToken),
    loadCampaignCategories(campaign, user.githubToken)
  ]);
  const themeVars = themeToCssVars(theme) as CSSProperties;
  return (
    <CampaignFrame id={campaign.id} name={campaign.name} role={campaign.role} preset={theme.preset} themeVars={themeVars}>
      <header className="topbar">
        <div>
          <Link href={`/campaigns/${campaign.id}`} className="quiet-link">{campaign.name}</Link>
          <h1><UiText en="Wiki page" ru="Страница" /></h1>
        </div>
        {campaign.role !== "player" && campaign.storageBackend !== "local" && <a className="button secondary" href={`https://github.com/${campaign.owner}/${campaign.repo}/tree/${campaign.branch}/wiki/pages/${slug}.md`}><UiText en="Open source" ru="Открыть исходник" /></a>}
      </header>
      <PageEditor campaign={clientCampaign(campaign)} slug={slug} categories={categories} />
    </CampaignFrame>
  );
}
