import { AppBar, UiText } from "@/app/components/app-bar";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import AdminUsersClient from "./users-client";

export default async function GlobalAdminPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (!user.isAdmin) redirect("/dashboard");

  return (
    <>
    <AppBar admin />
    <main id="ux-main" tabIndex={-1} className="app-shell">
      <header className="topbar">
        <div>
          <h1><UiText en="Global Admin" ru="Управление аккаунтами" /></h1>
          <p className="muted"><UiText en="Manage CampaignRepo accounts." ru="Пользователи и доступ к CampaignRepo." /></p>
        </div>
      </header>
      <AdminUsersClient currentUserId={user.id} />
    </main>
    </>
  );
}
