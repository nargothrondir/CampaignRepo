"use client";

import { usePreferences } from "./ui-preferences";
import { useRef, useState } from "react";
import { Database, RefreshCw, Upload, Wrench } from "lucide-react";

type MaintenanceAction = {
  label: string;
  kind: "index" | "repair" | "sync" | "refresh";
  run: () => unknown | Promise<unknown>;
};

export default function MaintenanceMenu({ actions }: { actions: MaintenanceAction[] }) {
  const { t } = usePreferences();
  const menu = useRef<HTMLDetailsElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const icons = { index: Database, repair: Wrench, sync: Upload, refresh: RefreshCw };
  return (
    <div className="maintenance-control">
      <details className="maintenance-menu" ref={menu}>
        <summary title={t("Repository maintenance", "Обслуживание хранилища")}><Wrench size={16} aria-hidden="true" />{t("Maintenance", "Обслуживание")}</summary>
        <div className="maintenance-options">
          {actions.map((action) => {
            const Icon = icons[action.kind];
            return <button key={action.label} type="button" disabled={busy} onClick={async () => {
              setBusy(true);
              setError("");
              if (menu.current) menu.current.open = false;
              try { await action.run(); }
              catch (error) { setError(error instanceof Error ? error.message : t("Maintenance failed.", "Не удалось завершить обслуживание.")); }
              finally { setBusy(false); }
            }}><Icon size={16} aria-hidden="true" />{action.label}</button>;
          })}
        </div>
      </details>
      {busy && <span role="status">{t("Working...", "Выполнение…")}</span>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
  );
}
