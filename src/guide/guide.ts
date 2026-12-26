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

const RU_FLAG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" width="16" height="11" class="flag-icon"><g fill-rule="evenodd" stroke-width="1pt"><path fill="#fff" d="M0 0h640v160H0z"/><path fill="#0039a6" d="M0 160h640v160H0z"/><path fill="#d52b1e" d="M0 320h640v160H0z"/></g></svg>`;
const GB_FLAG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" width="16" height="11" class="flag-icon"><path fill="#012169" d="M0 0h640v480H0z"/><path fill="#fff" d="m75 0 244 181L562 0h78v62L400 241l240 178v61h-80L320 301 81 480H0v-60l239-179L0 64V0h75z"/><path fill="#c8102e" d="m424 288 216 159v33h-44L380 318l44-30zm-208 0-44 30L0 448v32h43l193-144-20-48zM640 0v10l-200 150 20 48L640 68V0zm-407 192L40 42H0V0l213 162 20 30z"/><path fill="#fff" d="M240 0h160v480H240zM0 160h640v160H0z"/><path fill="#c8102e" d="M266 0h108v480H266zM0 186h640v108H0z"/></svg>`;

function parseFlagSvg(svgMarkup: string): SVGElement {
  const doc = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
  return document.importNode(doc.documentElement, true) as unknown as SVGElement;
}

function updateLangButton(lang: SupportedLocale): void {
  const toggleBtn = document.getElementById("lang-toggle");
  if (!toggleBtn) return;
  const label = document.createElement("span");
  label.textContent = lang === "ru" ? "Русский" : "English";
  const flag = parseFlagSvg(lang === "ru" ? RU_FLAG_SVG : GB_FLAG_SVG);
  toggleBtn.replaceChildren(flag, label);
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

  searchInput.addEventListener("input", () => {
    const query = searchInput.value.trim().toLowerCase();

    if (!query) {
      cards.forEach((card) => {
        card.classList.remove("is-hidden");
        card.querySelectorAll<HTMLElement>(".item, .param-box").forEach((el) => el.classList.remove("is-hidden"));
      });
      return;
    }

    cards.forEach((card) => {
      const items = Array.from(card.querySelectorAll<HTMLElement>(".item, .param-box"));
      let visibleCount = 0;

      if (items.length === 0) {
        const text = card.textContent?.toLowerCase() ?? "";
        const matches = text.includes(query);
        card.classList.toggle("is-hidden", !matches);
        return;
      }

      items.forEach((item) => {
        const text = item.textContent?.toLowerCase() ?? "";
        const keywords = item.dataset.keywords?.toLowerCase() ?? "";
        const matches = text.includes(query) || keywords.includes(query);
        item.classList.toggle("is-hidden", !matches);
        if (matches) visibleCount++;
      });

      card.classList.toggle("is-hidden", visibleCount === 0);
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
