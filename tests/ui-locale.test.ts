// @vitest-environment jsdom

import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/login/page";
import { UiProvider } from "@/app/components/ui-preferences";
import { formatCount, resolveAppearance, resolveLocale } from "@/lib/ui-locale";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams()
}));

describe("UI preferences", () => {
  it("honors supported cookie values before weighted language ranges", () => {
    expect(resolveLocale("ru", "en-US")).toBe("ru");
    expect(resolveLocale("en", "ru")).toBe("en");
    expect(resolveLocale("not-a-locale", "de, en;q=0.2, RU-ru;q=0.9")).toBe("ru");
    expect(resolveLocale(undefined, "ru-RU, en")).toBe("ru");
    expect(resolveLocale(undefined, "ru;q=0,en-GB")).toBe("en");
    expect(resolveLocale(undefined, "ru;q=2, ru;q=oops, rua, *")).toBe("en");
    expect(resolveLocale(undefined, null)).toBe("en");
    expect(resolveAppearance("dark")).toBe("dark");
    expect(resolveAppearance("light")).toBe("light");
    expect(resolveAppearance("campaign")).toBe("campaign");
    expect(resolveAppearance("unknown")).toBe("system");
  });

  it("formats counts with the selected language's plural rules", () => {
    const pages = (count: number) => formatCount("ru", count, {
      en: ["page", "pages"], ru: ["страница", "страницы", "страниц"]
    });
    expect([0, 1, 2, 5, 11, 21, 22, 111].map(pages)).toEqual([
      "0 страниц", "1 страница", "2 страницы", "5 страниц", "11 страниц", "21 страница", "22 страницы", "111 страниц"
    ]);
  });

  it("changes language and appearance without remounting form fields or showing raw server errors", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: false, status: 429, headers: new Headers({ "Retry-After": "61" }),
      json: async () => ({ error: "Untrusted diagnostic" })
    }));
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    try {
      await act(async () => root.render(createElement(UiProvider, {
        locale: "en", appearance: "system", children: createElement(LoginPage)
      })));
      const login = host.querySelector<HTMLInputElement>('input[name="login"]')!;
      const password = host.querySelector<HTMLInputElement>('input[name="password"]')!;
      login.value = "guest@example.test";
      password.value = "synthetic draft";
      await act(async () => host.querySelector("button[type=submit]")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
      expect(host.querySelector('[role="alert"]')?.textContent).toContain("2 minutes");

      const choose = async (label: string, value: string) => {
        const select = host.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!;
        select.value = value;
        await act(async () => select.dispatchEvent(new Event("change", {bubbles:true})));
      };
      await choose("Language", "ru");
      await choose("Оформление", "dark");
      expect(router.refresh).toHaveBeenCalledOnce();
      expect(router.push).not.toHaveBeenCalled();
      expect(document.documentElement.lang).toBe("ru");
      expect(document.documentElement.dataset.appearance).toBe("dark");
      expect(document.cookie).toContain("cr-locale=ru");
      expect(document.cookie).toContain("cr-appearance=dark");
      expect(host.querySelector("h1")?.textContent).toBe("Вход");
      expect(host.querySelector('[role="alert"]')?.textContent).toContain("2 минуты");
      expect(host.textContent).not.toContain("Untrusted diagnostic");
      expect(host.querySelector('input[name="login"]')).toBe(login);
      expect(host.querySelector('input[name="password"]')).toBe(password);
      expect(password.value).toBe("synthetic draft");
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  });
});
