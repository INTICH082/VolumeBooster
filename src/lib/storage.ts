import {
  DEFAULT_GLOBAL_SETTINGS,
  DEFAULT_SITE_SETTINGS,
  type GlobalSettings,
  type SiteSettings,
} from "./types";

const SITE_PREFIX = "site:";
const GLOBAL_KEY = "global";

function pickStorage(): chrome.storage.StorageArea {
  return chrome.storage.sync ?? chrome.storage.local;
}

async function safeSet(items: Record<string, unknown>): Promise<boolean> {
  try {
    await pickStorage().set(items);
    return true;
  } catch (err) {
    console.warn("[SoundEnhancer] Failed to save settings (storage quota likely exceeded):", err);
    return false;
  }
}

export async function getSiteSettings(origin: string): Promise<SiteSettings> {
  const key = SITE_PREFIX + origin;
  const result = await pickStorage().get(key);
  const stored = result[key] as Partial<SiteSettings> | undefined;
  return {
    ...DEFAULT_SITE_SETTINGS,
    ...stored,
    eq: { ...DEFAULT_SITE_SETTINGS.eq, ...stored?.eq },
    multibandCompressor: { ...DEFAULT_SITE_SETTINGS.multibandCompressor, ...stored?.multibandCompressor },
    deEsser: { ...DEFAULT_SITE_SETTINGS.deEsser, ...stored?.deEsser },
    notchFilter: { ...DEFAULT_SITE_SETTINGS.notchFilter, ...stored?.notchFilter },
  };
}

export async function setSiteSettings(origin: string, settings: Partial<SiteSettings>): Promise<SiteSettings> {
  const current = await getSiteSettings(origin);
  const next: SiteSettings = { ...current, ...settings };
  await safeSet({ [SITE_PREFIX + origin]: next });
  return next;
}

export async function getAllSiteSettings(): Promise<Record<string, SiteSettings>> {
  const all = await pickStorage().get(null);
  const result: Record<string, SiteSettings> = {};
  for (const [key, value] of Object.entries(all)) {
    if (key.startsWith(SITE_PREFIX)) {
      result[key.slice(SITE_PREFIX.length)] = value as SiteSettings;
    }
  }
  return result;
}

export async function removeSiteSettings(origin: string): Promise<void> {
  await pickStorage().remove(SITE_PREFIX + origin);
}

export async function getGlobalSettings(): Promise<GlobalSettings> {
  const result = await pickStorage().get(GLOBAL_KEY);
  const stored = result[GLOBAL_KEY] as Partial<GlobalSettings> | undefined;
  return {
    ...DEFAULT_GLOBAL_SETTINGS,
    ...stored,
    defaultEq: { ...DEFAULT_GLOBAL_SETTINGS.defaultEq, ...stored?.defaultEq },
  };
}

export async function setGlobalSettings(settings: Partial<GlobalSettings>): Promise<GlobalSettings> {
  const current = await getGlobalSettings();
  const next: GlobalSettings = { ...current, ...settings };
  await safeSet({ [GLOBAL_KEY]: next });
  return next;
}

export function onStorageChanged(
  callback: (changes: { [key: string]: chrome.storage.StorageChange }) => void,
): void {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "sync" || areaName === "local") callback(changes);
  });
}