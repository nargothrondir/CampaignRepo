import { redirect } from "next/navigation";
import { AppBar, UiText } from "@/app/components/app-bar";
import { clientUser, clientCampaign } from "@/lib/permissions";
import { currentUser } from "@/lib/auth";
import { listCampaigns } from "@/lib/db";
import { isGitHubAppConfigured } from "@/lib/github";
import DashboardClient from "./dashboard-client";

export default async function DashboardPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const campaigns = listCampaigns(user.id);

  return (
    <>
      <AppBar admin={user.isAdmin} />
      <main id="ux-main" tabIndex={-1} className="app-shell dashboard-shell">
        <h1><UiText en="Campaign dashboard" ru="Мои кампании" /></h1>
        <DashboardClient
          user={clientUser(user)}
          githubConnected={Boolean(user.githubToken)}
          isGitHubApp={Boolean(user.githubToken?.startsWith("github-app:"))}
          campaigns={campaigns.map(clientCampaign)}
          githubAppConfigured={isGitHubAppConfigured()}
          githubEnabled={process.env.CAMPAIGNREPO_GITHUB === "1"}
          mcpEnabled={process.env.CAMPAIGNREPO_MCP === "1"}
        />
      </main>
    </>
  );
}
