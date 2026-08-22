import { getGlobalSettings, setGlobalSettings } from "../lib/storage";
import { getMessage, resolveEffectiveLocale, setLanguageOverride, type SupportedLocale } from "../lib/i18n";

let currentLanguage: SupportedLocale = resolveEffectiveLocale("auto");

function applyI18n(): void {
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = getMessage(key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (key) el.title = getMessage(key);
  });
  document.querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]").forEach((el) => {
    const key = el.dataset.i18nPlaceholder;
    if (key) el.placeholder = getMessage(key);
  });
}

function updateLangButton(lang: SupportedLocale): void {
  const flagEl = document.getElementById("lang-flag");
  const textEl = document.getElementById("lang-text");
  if (flagEl && textEl) {
    if (lang === "ru") {
      flagEl.textContent = "🇬🇧";
      textEl.textContent = "English";
    } else {
      flagEl.textContent = "🇷🇺";
      textEl.textContent = "Русский";
    }
  }
}

async function initLanguage(): Promise<void> {
  const global = await getGlobalSettings();
  currentLanguage = resolveEffectiveLocale(global.language);
  if (global.language !== "auto") {
    await setLanguageOverride(global.language);
  }
  applyI18n();
  updateLangButton(currentLanguage);
}

async function toggleLanguage(): Promise<void> {
  const next: SupportedLocale = currentLanguage === "ru" ? "en" : "ru";
  currentLanguage = next;
  await setGlobalSettings({ language: next });
  await setLanguageOverride(next);
  applyI18n();
  updateLangButton(next);
}

function initSearch(): void {
  const searchInput = document.getElementById("guide-search") as HTMLInputElement | null;
  if (!searchInput) return;

  const cards = Array.from(document.querySelectorAll<HTMLElement>(".card"));
  const sections = Array.from(document.querySelectorAll<HTMLElement>(".section"));

  searchInput.addEventListener("input", () => {
    const query = searchInput.value.trim().toLowerCase();

    if (!query) {
      cards.forEach((c) => c.classList.remove("is-hidden"));
      sections.forEach((s) => s.classList.remove("is-hidden"));
      return;
    }

    sections.forEach((section) => {
      const sectionCards = Array.from(section.querySelectorAll<HTMLElement>(".card"));
      let visibleCount = 0;

      sectionCards.forEach((card) => {
        const text = card.textContent?.toLowerCase() ?? "";
        const keywords = card.dataset.keywords?.toLowerCase() ?? "";
        const matches = text.includes(query) || keywords.includes(query);

        card.classList.toggle("is-hidden", !matches);
        if (matches) visibleCount++;
      });

      section.classList.toggle("is-hidden", visibleCount === 0);
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  void initLanguage();
  initSearch();

  const langToggleBtn = document.getElementById("lang-toggle");
  langToggleBtn?.addEventListener("click", () => {
    void toggleLanguage();
  });
});
