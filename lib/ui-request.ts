import { cookies, headers } from "next/headers";
import { appearanceCookie, localeCookie, resolveAppearance, resolveLocale, type UiPreferences } from "./ui-locale";

export async function requestPreferences(): Promise<UiPreferences> {
  const [jar, requestHeaders] = await Promise.all([cookies(), headers()]);
  return {
    locale: resolveLocale(jar.get(localeCookie)?.value, requestHeaders.get("accept-language")),
    appearance: resolveAppearance(jar.get(appearanceCookie)?.value)
  };
}
