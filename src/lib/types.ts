export interface SiteSettings {
  gain: number;
  enabled: boolean;
  limiterEnabled: boolean;
}

export interface GlobalSettings {
  defaultGain: number;
  defaultLimiterEnabled: boolean;
  useTabCaptureFallback: boolean;
}

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  defaultGain: 1,
  defaultLimiterEnabled: true,
  useTabCaptureFallback: true,
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  gain: 1,
  enabled: true,
  limiterEnabled: true,
};

export const MIN_GAIN = 0;
export const MAX_GAIN = 5;
export const GAIN_STEP = 0.05;

export type ExtensionMessage =
  | { type: "SET_GAIN"; origin: string; gain: number }
  | { type: "SET_ENABLED"; origin: string; enabled: boolean }
  | { type: "SET_LIMITER"; origin: string; limiterEnabled: boolean }
  | { type: "GET_STATE"; origin: string }
  | { type: "STATE_RESPONSE"; origin: string; settings: SiteSettings; meterSupported: boolean }
  | { type: "METER_UPDATE"; origin: string; peak: number; rms: number; clipping: boolean }
  | { type: "REQUEST_TAB_CAPTURE"; tabId: number; origin: string; gain: number; limiterEnabled: boolean }
  | { type: "STOP_TAB_CAPTURE"; tabId: number }
  | { type: "CONTENT_ATTACHED"; origin: string; elementCount: number }
  | { type: "REQUEST_TAB_CAPTURE_HINT"; origin: string };

export function originFromUrl(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

export function gainToDb(gain: number): number {
  if (gain <= 0) return -Infinity;
  return 20 * Math.log10(gain);
}