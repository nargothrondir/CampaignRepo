export type Locale = "en" | "ru";
export type Appearance = "system" | "light" | "dark" | "campaign";
export type UiPreferences = { locale: Locale; appearance: Appearance };

export const localeCookie = "cr-locale";
export const appearanceCookie = "cr-appearance";

// Only accept exact preference values. Language ranges are allowed in the HTTP header.
export function resolveLocale(preference?: string, acceptLanguage?: string | null): Locale {
  if (preference === "ru" || preference === "en") return preference;

  let best: Locale = "en";
  let quality = 0;
  for (const range of acceptLanguage?.split(",") ?? []) {
    const match = /^(ru|en)(?:-[a-z0-9]{1,8})*(?:\s*;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?$/i.exec(range.trim());
    if (!match) continue;
    const weight = Number(match[2] ?? 1);
    if (weight > quality) {
      best = match[1].toLowerCase() === "ru" ? "ru" : "en";
      quality = weight;
    }
  }
  return best;
}

export function resolveAppearance(preference?: string): Appearance {
  return preference === "dark" || preference === "light" || preference === "campaign" ? preference : "system";
}

export function translate(locale: Locale, en: string, ru: string) {
  return locale === "ru" ? ru : en;
}

// Keep grammatical forms together at the point where the message is defined.
export function formatCount(locale: Locale, count: number, forms: {
  en: [one: string, other: string];
  ru: [one: string, few: string, many: string];
}) {
  const rule = new Intl.PluralRules(locale).select(count);
  const noun = locale === "en"
    ? forms.en[rule === "one" ? 0 : 1]
    : forms.ru[rule === "one" ? 0 : rule === "few" ? 1 : 2];
  return `${new Intl.NumberFormat(locale).format(count)} ${noun}`;
}
