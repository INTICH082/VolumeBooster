export interface EqSettings {
  /** ~60 Hz low shelf — sub-bass / rumble */
  subBass: number;
  /** ~250 Hz peaking — bass body */
  bass: number;
  /** ~1000 Hz peaking — midrange */
  mid: number;
  /** ~4000 Hz peaking — presence / clarity */
  presence: number;
  /** ~12000 Hz high shelf — air / treble */
  treble: number;
}

export interface MultibandCompressorSettings {
  enabled: boolean;
  /** 0..100 — how much gain-reduction is applied to the low band (< ~200 Hz). */
  low: number;
  /** 0..100 — how much gain-reduction is applied to the mid band (~200 Hz – 2 kHz). */
  mid: number;
  /** 0..100 — how much gain-reduction is applied to the high band (> ~2 kHz). */
  high: number;
}

export interface DeEsserSettings {
  enabled: boolean;
  /** 0..100 — how aggressively sibilance above `frequency` is compressed. */
  amount: number;
  /** Hz — the split point between "normal" audio and the sibilant band being tamed. */
  frequency: number;
}

export interface NotchFilterSettings {
  enabled: boolean;
  /** Hz — the exact frequency that gets cut (e.g. 50/60 Hz mains hum, or a whistling tone). */
  frequency: number;
}

export interface SiteSettings {
  gain: number;
  enabled: boolean;
  limiterEnabled: boolean;
  eq: EqSettings;
  noiseGateEnabled: boolean;
  noiseGateThreshold: number;
  mono: boolean;
  pan: number;
  normalizationEnabled: boolean;
  targetLufs: number;
  multibandCompressor: MultibandCompressorSettings;
  deEsser: DeEsserSettings;
  notchFilter: NotchFilterSettings;
}

export interface GlobalSettings {
  defaultGain: number;
  defaultLimiterEnabled: boolean;
  useTabCaptureFallback: boolean;
  defaultEq: EqSettings;
  defaultNormalizationEnabled: boolean;
  defaultTargetLufs: number;
}

export const DEFAULT_EQ: EqSettings = { subBass: 0, bass: 0, mid: 0, presence: 0, treble: 0 };

export const DEFAULT_MULTIBAND_COMPRESSOR: MultibandCompressorSettings = {
  enabled: false,
  low: 35,
  mid: 30,
  high: 25,
};

export const DEFAULT_DEESSER: DeEsserSettings = {
  enabled: false,
  amount: 50,
  frequency: 6000,
};

export const DEFAULT_NOTCH_FILTER: NotchFilterSettings = {
  enabled: false,
  frequency: 60,
};

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  defaultGain: 1,
  defaultLimiterEnabled: true,
  useTabCaptureFallback: true,
  defaultEq: DEFAULT_EQ,
  defaultNormalizationEnabled: false,
  defaultTargetLufs: -16,
};

export const DEFAULT_SITE_SETTINGS: SiteSettings = {
  gain: 1,
  enabled: true,
  limiterEnabled: true,
  eq: DEFAULT_EQ,
  noiseGateEnabled: false,
  noiseGateThreshold: 0.02,
  mono: false,
  pan: 0,
  normalizationEnabled: false,
  targetLufs: -16,
  multibandCompressor: DEFAULT_MULTIBAND_COMPRESSOR,
  deEsser: DEFAULT_DEESSER,
  notchFilter: DEFAULT_NOTCH_FILTER,
};

export const MIN_TARGET_LUFS = -24;
export const MAX_TARGET_LUFS = -6;

export const MIN_GAIN = 0;
export const MAX_GAIN = 5;
export const GAIN_STEP = 0.05;
export const MIN_EQ_DB = -15;
export const MAX_EQ_DB = 15;

export const MIN_MB_AMOUNT = 0;
export const MAX_MB_AMOUNT = 100;

export const MIN_DEESSER_FREQ = 3000;
export const MAX_DEESSER_FREQ = 10000;

export const MIN_NOTCH_FREQ = 20;
export const MAX_NOTCH_FREQ = 16000;

/** Number of frequency bands the spectrum meter is split into (shared between the
 * AudioBooster's analysis code and the popup's rendering code, so both agree on the shape
 * of the `spectrum` array carried in METER_UPDATE messages). */
export const SPECTRUM_BAND_COUNT = 28;

export interface AudioPreset {
  id: string;
  labelKey: string;
  descriptionKey: string;
  gain: number;
  eq: EqSettings;
  noiseGateEnabled: boolean;
  noiseGateThreshold: number;
}

export const AUDIO_PRESETS: AudioPreset[] = [
  {
    id: "normal",
    labelKey: "presetNormal",
    descriptionKey: "presetNormalDesc",
    gain: 1,
    eq: { subBass: 0, bass: 0, mid: 0, presence: 0, treble: 0 },
    noiseGateEnabled: false,
    noiseGateThreshold: 0.02,
  },
  {
    id: "music",
    labelKey: "presetMusic",
    descriptionKey: "presetMusicDesc",
    gain: 1.2,
    eq: { subBass: 4, bass: 3, mid: -1, presence: 1, treble: 3 },
    noiseGateEnabled: false,
    noiseGateThreshold: 0.02,
  },
  {
    id: "voice",
    labelKey: "presetVoice",
    descriptionKey: "presetVoiceDesc",
    gain: 1.3,
    eq: { subBass: -6, bass: -3, mid: 5, presence: 4, treble: 1 },
    noiseGateEnabled: true,
    noiseGateThreshold: 0.03,
  },
  {
    id: "movie",
    labelKey: "presetMovie",
    descriptionKey: "presetMovieDesc",
    gain: 1.15,
    eq: { subBass: 3, bass: 1, mid: 3, presence: 2, treble: 2 },
    noiseGateEnabled: true,
    noiseGateThreshold: 0.015,
  },
  {
    id: "bass",
    labelKey: "presetBass",
    descriptionKey: "presetBassDesc",
    gain: 1.1,
    eq: { subBass: 11, bass: 7, mid: -2, presence: -1, treble: 0 },
    noiseGateEnabled: false,
    noiseGateThreshold: 0.02,
  },
];

export type ExtensionMessage =
  | { type: "SET_GAIN"; origin: string; gain: number }
  | { type: "SET_ENABLED"; origin: string; enabled: boolean }
  | { type: "SET_LIMITER"; origin: string; limiterEnabled: boolean }
  | { type: "SET_EQ"; origin: string; eq: EqSettings }
  | { type: "SET_NOISE_GATE"; origin: string; enabled: boolean; threshold: number }
  | { type: "SET_MONO"; origin: string; mono: boolean }
  | { type: "SET_PAN"; origin: string; pan: number }
  | { type: "SET_NORMALIZATION"; origin: string; enabled: boolean; targetLufs: number }
  | { type: "APPLY_SETTINGS"; origin: string; settings: SiteSettings }
  | { type: "APPLY_SETTINGS_TO_TAB"; tabId: number; origin: string; settings: SiteSettings }
  | { type: "UPDATE_CAPTURE_SETTINGS"; tabId: number; settings: SiteSettings }
  | { type: "GET_STATE"; origin: string }
  | { type: "STATE_RESPONSE"; origin: string; settings: SiteSettings; meterSupported: boolean; usingDeepCapture: boolean }
  | { type: "METER_UPDATE"; origin: string; peak: number; rms: number; clipping: boolean; lufs: number | null; spectrum: number[] }
  | { type: "REQUEST_TAB_CAPTURE"; tabId: number; origin: string }
  | { type: "START_CAPTURE_WITH_STREAM_ID"; tabId: number; origin: string; streamId: string }
  | { type: "START_CAPTURE_RESULT"; ok: boolean; error?: string }
  | { type: "STOP_TAB_CAPTURE"; tabId: number }
  | { type: "CONTENT_ATTACHED"; origin: string; elementCount: number }
  | { type: "REQUEST_TAB_CAPTURE_HINT"; origin: string }
  | { type: "DEEP_CAPTURE_STATE"; origin: string; active: boolean }
  | { type: "GET_TAB_ORIGIN" }
  | { type: "TAB_ORIGIN_RESPONSE"; origin: string }
  | { type: "IS_CAPTURE_ACTIVE"; tabId: number }
  | { type: "CAPTURE_ACTIVE_RESPONSE"; active: boolean };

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