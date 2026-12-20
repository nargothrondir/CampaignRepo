import type { Metadata } from "next";
import "./globals.css";
import "./theme-presets.css";
import "./foundation.css";
import "./navigation.css";
import "./investigation.css";
import "./board-tags.css";
import "./dossier.css";
import "./focus.css";
import CommandPalette from "./components/command-palette";
import { UiProvider } from "./components/ui-preferences";
import { requestPreferences } from "@/lib/ui-request";

export const metadata: Metadata = {
  title: "CampaignRepo",
  description: "CampaignRepo · RPG",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "CampaignRepo", statusBarStyle: "default" },
  other: { "mobile-web-app-capable": "yes" }
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const preferences = await requestPreferences();
  return (
    <html lang={preferences.locale} data-appearance={preferences.appearance}>
      <body>
        <UiProvider {...preferences} readOnly={process.env.CAMPAIGNREPO_READ_ONLY === "1"}>
          {children}
          <CommandPalette />
        </UiProvider>
        <script dangerouslySetInnerHTML={{ __html: 'if("serviceWorker" in navigator){navigator.serviceWorker.register("/sw.js").catch(()=>{})}' }} />
      </body>
    </html>
  );
}
