"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { PreferenceControls, usePreferences } from "@/app/components/ui-preferences";

export default function ChangePasswordPage() {
  const { t } = usePreferences();
  const router = useRouter();
  const messages = {
    mismatch: t("New passwords do not match.", "Новые пароли не совпадают."),
    reuse: t("Choose a different password.", "Новый пароль должен отличаться от текущего."),
    length: t("Use at least 12 characters and at most 72 UTF-8 bytes.", "Введите не менее 12 символов и не более 72 байт в UTF-8."),
    incorrect: t("Current password is incorrect.", "Текущий пароль неверен."),
    changed: t("Sign in again.", "Войдите снова."),
    failed: t("Could not change password.", "Не удалось сменить пароль.")
  };
  const [error, setError] = useState<keyof typeof messages | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const currentPassword = form.get("currentPassword");
    const newPassword = String(form.get("newPassword") || "");
    if (newPassword !== form.get("confirmPassword")) return setError("mismatch");
    if (newPassword === currentPassword) return setError("reuse");
    if (newPassword.length < 12 || new TextEncoder().encode(newPassword).length > 72) return setError("length");
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      if (!res.ok) {
        setError(res.status === 401 ? "incorrect" : res.status === 409 ? "changed" : "failed");
        return;
      }
      router.push("/dashboard");
    } catch {
      setError("failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-panel">
        <PreferenceControls />
        <div>
          <p className="eyebrow">CampaignRepo</p>
          <h1>{t("Change password", "Смена пароля")}</h1>
          <p className="muted">{t("Replace your temporary password with at least 12 characters (up to 72 UTF-8 bytes).", "Замените временный пароль. Новый пароль должен содержать не менее 12 символов и занимать до 72 байт в UTF-8.")}</p>
        </div>
        <form onSubmit={submit} className="stack" aria-busy={busy}>
          <label>{t("Current password", "Текущий пароль")}<input name="currentPassword" type="password" autoComplete="current-password" required /></label>
          <label>{t("New password", "Новый пароль")}<input name="newPassword" type="password" autoComplete="new-password" minLength={12} required /></label>
          <label>{t("Confirm new password", "Повторите новый пароль")}<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required /></label>
          {error && <p className="error" role="alert">{messages[error]}</p>}
          <button type="submit" disabled={busy}>{busy ? t("Saving…", "Сохраняем…") : t("Change password", "Сменить пароль")}</button>
        </form>
      </section>
    </main>
  );
}
