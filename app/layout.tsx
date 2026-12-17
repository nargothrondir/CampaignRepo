import type { Metadata } from "next";
import "./globals.css";
import "./theme-presets.css";
import CommandPalette from "./components/command-palette";
import MobileTabBar from "./components/mobile-tab-bar";
import RepoRefreshButton from "./components/repo-refresh-button";
import ThemePicker from "./components/theme-picker";

export const metadata: Metadata = {
  title: "CampaignRepo",
  description: "Git-backed RPG campaign platform for Game Masters",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "CampaignRepo", statusBarStyle: "black-translucent" },
  other: { "mobile-web-app-capable": "yes" }
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <head>
        <meta name="theme-color" content="#0d0d0f" />
      </head>
      <body>
        <a href="#main-content" className="skip-link">Skip to content</a>
        {children}
        <RepoRefreshButton />
        <ThemePicker />
        <MobileTabBar />
        <CommandPalette />
        <script dangerouslySetInnerHTML={{ __html: `if("serviceWorker" in navigator){navigator.serviceWorker.register("/sw.js").catch(()=>{})}` }} />
      </body>
    </html>
  );
}
