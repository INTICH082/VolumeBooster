export type SupportedLocale = "en" | "ru";
export type LanguagePreference = "auto" | SupportedLocale;

interface MessageEntry {
  message: string;
  placeholders?: Record<string, { content: string }>;
}

let overrideMessages: Record<string, MessageEntry> | null = null;
let overrideLocale: SupportedLocale | null = null;

/** The locale currently being force-applied, or null if following the browser's language. */
export function getActiveOverrideLocale(): SupportedLocale | null {
  return overrideLocale;
}

/** Resolves a language preference (including "auto") to one of our two supported locales,
 * the same way the browser would pick a default. */
export function resolveEffectiveLocale(pref: LanguagePreference): SupportedLocale {
  if (pref === "en" || pref === "ru") return pref;
  const browserLang = chrome.i18n.getUILanguage().split("-")[0];
  return browserLang === "ru" ? "ru" : "en";
}

/** Loads (or clears) a manual locale override. Safe to call repeatedly — cheap local read. */
export async function setLanguageOverride(pref: LanguagePreference): Promise<void> {
  if (pref === "auto") {
    overrideMessages = null;
    overrideLocale = null;
    document.documentElement.lang = chrome.i18n.getUILanguage().split("-")[0] || "en";
    return;
  }
  try {
    const url = chrome.runtime.getURL(`_locales/${pref}/messages.json`);
    const response = await fetch(url);
    overrideMessages = (await response.json()) as Record<string, MessageEntry>;
    overrideLocale = pref;
    document.documentElement.lang = pref;
  } catch {
    // If the locale file couldn't be loaded for any reason, fail open to the browser default
    // rather than leaving the UI without any text.
    overrideMessages = null;
    overrideLocale = null;
  }
}

/** Drop-in replacement for chrome.i18n.getMessage() that honors an active override. */
export function getMessage(key: string, substitutions?: string | string[]): string {
  if (!overrideMessages) {
    return chrome.i18n.getMessage(key, substitutions);
  }
  const entry = overrideMessages[key];
  if (!entry) return chrome.i18n.getMessage(key, substitutions);

  const subs = substitutions == null ? [] : Array.isArray(substitutions) ? substitutions : [substitutions];
  let text = entry.message;

  if (entry.placeholders) {
    for (const [name, placeholder] of Object.entries(entry.placeholders)) {
      const match = /^\$(\d+)$/.exec(placeholder.content);
      const value = match ? (subs[Number(match[1]) - 1] ?? "") : placeholder.content;
      text = text.split(`$${name.toUpperCase()}$`).join(value);
    }
  }

  return text;
}