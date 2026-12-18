"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import KineticBackground from "@/app/components/kinetic-background";
import Logo from "@/app/components/logo";
import { PreferenceControls, usePreferences } from "@/app/components/ui-preferences";
import { formatCount } from "@/lib/ui-locale";

function LoginForm() {
  const { locale, t } = usePreferences();
  const router = useRouter();
  const searchParams = useSearchParams();
  const next = searchParams.get("next") || "";
  const safeNext = /^\/(?:invite|campaigns|dashboard)(?:\/[A-Za-z0-9_-]+)*$/.test(next) ? next : "";
  const [error, setError] = useState<{ status: number; retryAfter?: number } | null>(null);
  const [busy, setBusy] = useState(false);

  function message() {
    if (error?.status === 401) return t("Invalid email or password.", "Неверный логин или пароль.");
    if (error?.status === 429) {
      if (!error.retryAfter) return t("Too many attempts. Try again later.", "Слишком много попыток. Повторите позже.");
      const wait = formatCount(locale, Math.ceil(error.retryAfter / 60), {
        en: ["minute", "minutes"], ru: ["минуту", "минуты", "минут"]
      });
      return t(`Too many attempts. Try again in about ${wait}.`, `Слишком много попыток. Повторите примерно через ${wait}.`);
    }
    return t("Could not sign in. Try again.", "Не удалось войти. Попробуйте ещё раз.");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ login: form.get("login"), password: form.get("password") })
      });
      if (!res.ok) {
        const seconds = Number(res.headers.get("Retry-After"));
        setError({ status: res.status, retryAfter: Number.isSafeInteger(seconds) && seconds > 0 ? seconds : undefined });
        return;
      }
      const data = await res.json();
      router.push(data.mustChangePassword ? "/change-password" : safeNext || "/dashboard");
    } catch {
      setError({ status: 0 });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-shell">
      <KineticBackground />
      <section className="auth-panel">
        <PreferenceControls />
        <div>
          <Logo href={null} size={40} />
          <h1>{t("Sign in", "Вход")}</h1>
          <p className="muted">{t("Manage your campaigns and read shared pages.", "Управляйте своими кампаниями и читайте общие материалы.")}</p>
        </div>
        <form onSubmit={submit} className="stack" aria-busy={busy}>
          <label>{t("Email or username", "Почта или имя пользователя")}<input name="login" autoComplete="username" required /></label>
          <label>{t("Password", "Пароль")}<input name="password" type="password" autoComplete="current-password" required /></label>
          {error && <p className="error" role="alert">{message()}</p>}
          <button type="submit" disabled={busy}>{busy ? t("Signing in…", "Входим…") : t("Sign in", "Войти")}</button>
        </form>
        <p className="muted">{t("Ask your instance operator for an account.", "Чтобы получить аккаунт, обратитесь к администратору сервера.")}</p>
        <p className="muted"><Link href="/getting-started">{t("Read the getting-started guide", "Как начать работу")}</Link></p>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
