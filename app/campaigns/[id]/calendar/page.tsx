import { CampaignFrame, UiText } from "@/app/components/app-bar";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { getCampaign } from "@/lib/db";
import CalendarClient from "./calendar-client";

export default async function CalendarPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  const { id } = await params;
  const campaign = getCampaign(user.id, Number(id));
  if (!campaign) redirect("/dashboard");
  if (campaign.role !== "owner" && campaign.role !== "gm") redirect(`/campaigns/${campaign.id}`);

  return (
    <CampaignFrame id={campaign.id} name={campaign.name} role={campaign.role}>
      <header className="topbar">
        <div>
          <Link href={`/campaigns/${campaign.id}`} className="quiet-link">{campaign.name}</Link>
          <h1><UiText en="World calendar" ru="Календарь мира" /></h1>
          <p className="muted"><UiText en="Define months, weekdays and the era, and track the current in-world date." ru="Настройте месяцы, дни недели, эпоху и текущую дату игрового мира." /></p>
        </div>
      </header>
      <CalendarClient campaign={campaign} />
    </CampaignFrame>
  );
}
