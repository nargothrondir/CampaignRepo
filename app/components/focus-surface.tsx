"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Maximize, Minimize } from "lucide-react";
import { MaintenanceBanner, usePreferences } from "./ui-preferences";

// Keep the same subtree mounted so entering focus mode preserves board drafts.
export default function FocusSurface({ tools, children }: { tools?: ReactNode; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const { t } = usePreferences();

  useEffect(() => {
    const el = root.current;
    function changed() {
      if (document.fullscreenElement !== el) {
        setExpanded(false);
        button.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  useEffect(() => {
    if (!expanded) return;
    const surfaces = document.querySelectorAll<HTMLElement>(".ux-bar, .ux-rail, .ux-tabs, .topbar, .skip-link");
    const prior = Array.from(surfaces).filter(el => !el.inert);
    prior.forEach(el => { el.inert = true; });
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape" && !document.fullscreenElement && !document.querySelector("dialog[open]")) {
        setExpanded(false);
        button.current?.focus({ preventScroll: true });
      }
    }
    document.addEventListener("keydown", escape);
    return () => {
      prior.forEach(el => { el.inert = false; });
      document.removeEventListener("keydown", escape);
    };
  }, [expanded]);

  async function toggle() {
    if (expanded) {
      if (document.fullscreenElement === root.current) await document.exitFullscreen().catch(() => {});
      setExpanded(false);
    } else {
      setExpanded(true);
      // iOS and embedded browsers may only support an in-page fullscreen view.
      if (document.fullscreenEnabled) await root.current?.requestFullscreen().catch(() => {});
    }
  }

  const label = expanded ? t("Exit fullscreen", "Выйти из полноэкранного режима") : t("Fullscreen", "На весь экран");
  return <div className="focus-surface" data-expanded={expanded} ref={root}>
    {expanded && <MaintenanceBanner />}
    <div className="focus-toolbar">
      {tools}
      <button type="button" className="focus-toggle" ref={button} onClick={toggle} aria-label={label} title={label} aria-pressed={expanded}>
        {expanded ? <Minimize size={18} /> : <Maximize size={18} />}<span>{label}</span>
      </button>
    </div>
    {children}
  </div>;
}
