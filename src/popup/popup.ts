import { getAllSiteSettings, getGlobalSettings, getSiteSettings, removeSiteSettings, setGlobalSettings, setSiteSettings } from "../lib/storage";
import {
  AUDIO_PRESETS,
  DEFAULT_SITE_SETTINGS,
  GAIN_WARNING_PERCENT,
  SPECTRUM_BAND_COUNT,
  gainToDb,
  gainToSlider,
  originFromUrl,
  sliderToGain,
  type ExtensionMessage,
  type SiteSettings,
} from "../lib/types";
import { logDiagnostic, describeError } from "../lib/diagnostics";
import { getMessage, resolveEffectiveLocale, setLanguageOverride, type SupportedLocale } from "../lib/i18n";

const METER_BAR_COUNT = SPECTRUM_BAND_COUNT;

function applyI18n(): void {
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = getMessage(key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (key) el.title = getMessage(key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-aria-label]").forEach((el) => {
    const key = el.dataset.i18nAriaLabel;
    if (key) el.setAttribute("aria-label", getMessage(key));
  });
}

function refreshPresetLabels(): void {
  for (const btn of document.querySelectorAll<HTMLButtonElement>(".preset")) {
    const preset = AUDIO_PRESETS.find((p) => p.id === btn.dataset.preset);
    if (!preset) continue;
    btn.title = getMessage(preset.descriptionKey);
    btn.textContent = getMessage(preset.labelKey);
  }
}

function buildPresetButtons(): HTMLButtonElement[] {
  const container = document.getElementById("presets") as HTMLElement;
  container.replaceChildren();
  return AUDIO_PRESETS.map((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset";
    btn.dataset.preset = preset.id;
    btn.title = getMessage(preset.descriptionKey);
    btn.textContent = getMessage(preset.labelKey);
    container.appendChild(btn);
    return btn;
  });
}

applyI18n();


const els = {
  enabledToggle: document.getElementById("enabled-toggle") as HTMLInputElement,
  statusDot: document.getElementById("status-dot") as HTMLElement,
  langToggle: document.getElementById("lang-toggle") as HTMLButtonElement,
  langToggleFlag: document.getElementById("lang-toggle-flag") as HTMLElement,
  eqDetails: document.getElementById("eq-details") as HTMLDetailsElement,
  effectsDetails: document.getElementById("effects-details") as HTMLDetailsElement,
  limiterToggle: document.getElementById("limiter-toggle") as HTMLInputElement,
  noiseGateToggle: document.getElementById("noise-gate-toggle") as HTMLInputElement,
  noiseGateRow: document.getElementById("noise-gate-row") as HTMLElement,
  noiseGateThreshold: document.getElementById("noise-gate-threshold") as HTMLInputElement,
  monoToggle: document.getElementById("mono-toggle") as HTMLInputElement,
  panSlider: document.getElementById("pan-slider") as HTMLInputElement,
  panValue: document.getElementById("pan-value") as HTMLOutputElement,
  normalizationToggle: document.getElementById("normalization-toggle") as HTMLInputElement,
  normalizationRow: document.getElementById("normalization-row") as HTMLElement,
  targetLufs: document.getElementById("target-lufs") as HTMLInputElement,
  targetLufsValue: document.getElementById("target-lufs-value") as HTMLOutputElement,
  spatialToggle: document.getElementById("spatial-toggle") as HTMLInputElement,
  spatialRow: document.getElementById("spatial-row") as HTMLElement,
  spatialWidth: document.getElementById("spatial-width") as HTMLInputElement,
  spatialWidthValue: document.getElementById("spatial-width-value") as HTMLOutputElement,
  bassSatToggle: document.getElementById("bass-sat-toggle") as HTMLInputElement,
  bassSatRow: document.getElementById("bass-sat-row") as HTMLElement,
  bassSatAmount: document.getElementById("bass-sat-amount") as HTMLInputElement,
  bassSatAmountValue: document.getElementById("bass-sat-amount-value") as HTMLOutputElement,
  lufsReadout: document.getElementById("lufs-readout") as HTMLElement,
  originLabel: document.getElementById("origin-label") as HTMLElement,
  captureNote: document.getElementById("capture-note") as HTMLElement,
  forceCaptureBtn: document.getElementById("force-capture-btn") as HTMLButtonElement,
  forceCaptureBtnLabel: document.getElementById("force-capture-btn-label") as HTMLElement,
  captureError: document.getElementById("capture-error") as HTMLElement,
  gainSlider: document.getElementById("gain-slider") as HTMLInputElement,
  gainPercent: document.getElementById("gain-percent") as HTMLElement,
  gainDb: document.getElementById("gain-db") as HTMLElement,
  gainWarning: document.getElementById("gain-warning") as HTMLElement,
  eqBass: document.getElementById("eq-bass") as HTMLInputElement,
  eqMid: document.getElementById("eq-mid") as HTMLInputElement,
  eqTreble: document.getElementById("eq-treble") as HTMLInputElement,
  eqSubBass: document.getElementById("eq-subBass") as HTMLInputElement,
  eqPresence: document.getElementById("eq-presence") as HTMLInputElement,
  eqBassValue: document.getElementById("eq-bass-value") as HTMLOutputElement,
  eqMidValue: document.getElementById("eq-mid-value") as HTMLOutputElement,
  eqTrebleValue: document.getElementById("eq-treble-value") as HTMLOutputElement,
  eqSubBassValue: document.getElementById("eq-subBass-value") as HTMLOutputElement,
  eqPresenceValue: document.getElementById("eq-presence-value") as HTMLOutputElement,
  eqCurveLine: document.getElementById("eq-curve-line") as unknown as SVGPathElement,
  eqCurveFill: document.getElementById("eq-curve-fill") as unknown as SVGPathElement,
  eqDotSubBass: document.getElementById("eq-dot-subBass") as unknown as SVGCircleElement,
  eqDotBass: document.getElementById("eq-dot-bass") as unknown as SVGCircleElement,
  eqDotMid: document.getElementById("eq-dot-mid") as unknown as SVGCircleElement,
  eqDotPresence: document.getElementById("eq-dot-presence") as unknown as SVGCircleElement,
  eqDotTreble: document.getElementById("eq-dot-treble") as unknown as SVGCircleElement,
  advancedDetails: document.getElementById("advanced-details") as HTMLDetailsElement,
  multibandToggle: document.getElementById("multiband-toggle") as HTMLInputElement,
  multibandRow: document.getElementById("multiband-row") as HTMLElement,
  multibandLow: document.getElementById("multiband-low") as HTMLInputElement,
  multibandMid: document.getElementById("multiband-mid") as HTMLInputElement,
  multibandHigh: document.getElementById("multiband-high") as HTMLInputElement,
  multibandLowValue: document.getElementById("multiband-low-value") as HTMLOutputElement,
  multibandMidValue: document.getElementById("multiband-mid-value") as HTMLOutputElement,
  multibandHighValue: document.getElementById("multiband-high-value") as HTMLOutputElement,
  deesserToggle: document.getElementById("deesser-toggle") as HTMLInputElement,
  deesserRow: document.getElementById("deesser-row") as HTMLElement,
  deesserAmount: document.getElementById("deesser-amount") as HTMLInputElement,
  deesserAmountValue: document.getElementById("deesser-amount-value") as HTMLOutputElement,
  deesserFrequency: document.getElementById("deesser-frequency") as HTMLInputElement,
  deesserFrequencyValue: document.getElementById("deesser-frequency-value") as HTMLOutputElement,
  notchToggle: document.getElementById("notch-toggle") as HTMLInputElement,
  notchRow: document.getElementById("notch-row") as HTMLElement,
  notchFrequency: document.getElementById("notch-frequency") as HTMLInputElement,
  notchFrequencyValue: document.getElementById("notch-frequency-value") as HTMLOutputElement,
  notchPreset50: document.getElementById("notch-preset-50") as HTMLButtonElement,
  notchPreset60: document.getElementById("notch-preset-60") as HTMLButtonElement,
  meterBars: document.getElementById("meter-bars") as HTMLElement,
  clipWarning: document.getElementById("clip-warning") as HTMLElement,
  guideLink: document.getElementById("guide-link") as HTMLButtonElement,
  optionsLink: document.getElementById("options-link") as HTMLButtonElement,
  resetAllBtn: document.getElementById("reset-all-btn") as HTMLButtonElement,
  presets: buildPresetButtons(),
};

let activeTabId: number | null = null;
let origin = "";
let clipStreak = 0;
let currentLanguage: SupportedLocale = resolveEffectiveLocale("auto");

const RU_FLAG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" width="18" height="12" class="flag-icon"><g fill-rule="evenodd" stroke-width="1pt"><path fill="#fff" d="M0 0h640v160H0z"/><path fill="#0039a6" d="M0 160h640v160H0z"/><path fill="#d52b1e" d="M0 320h640v160H0z"/></g></svg>`;
const GB_FLAG_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" width="18" height="12" class="flag-icon"><path fill="#012169" d="M0 0h640v480H0z"/><path fill="#fff" d="m75 0 244 181L562 0h78v62L400 241l240 178v61h-80L320 301 81 480H0v-60l239-179L0 64V0h75z"/><path fill="#c8102e" d="m424 288 216 159v33h-44L380 318l44-30zm-208 0-44 30L0 448v32h43l193-144-20-48zM640 0v10l-200 150 20 48L640 68V0zm-407 192L40 42H0V0l213 162 20 30z"/><path fill="#fff" d="M240 0h160v480H240zM0 160h640v160H0z"/><path fill="#c8102e" d="M266 0h108v480H266zM0 186h640v108H0z"/></svg>`;

function parseFlagSvg(svgMarkup: string): SVGElement {
  const doc = new DOMParser().parseFromString(svgMarkup, "image/svg+xml");
  return document.importNode(doc.documentElement, true) as unknown as SVGElement;
}

function updateLangToggleIcon(lang: SupportedLocale): void {
  // Shows the flag of the current active language (RU for Russian, GB for English)
  els.langToggleFlag.replaceChildren(parseFlagSvg(lang === "ru" ? RU_FLAG_SVG : GB_FLAG_SVG));
}

async function initLanguage(): Promise<void> {
  const global = await getGlobalSettings();
  currentLanguage = resolveEffectiveLocale(global.language);
  if (global.language !== "auto") {
    await setLanguageOverride(global.language);
    applyI18n();
    refreshPresetLabels();
  }
  updateLangToggleIcon(currentLanguage);
}

async function toggleLanguage(): Promise<void> {
  const next: SupportedLocale = currentLanguage === "ru" ? "en" : "ru";
  currentLanguage = next;
  await setGlobalSettings({ language: next });
  await setLanguageOverride(next);
  applyI18n();
  refreshPresetLabels();
  updateLangToggleIcon(next);
}

interface MeterBarNode {
  bar: HTMLElement;
  fill: HTMLElement;
  peak: HTMLElement;
}
const meterBarNodes: MeterBarNode[] = [];
const peakHoldLevels: number[] = new Array(METER_BAR_COUNT).fill(0);

function buildMeterBars(): void {
  els.meterBars.replaceChildren();
  meterBarNodes.length = 0;
  for (let i = 0; i < METER_BAR_COUNT; i++) {
    const bar = document.createElement("div");
    bar.className = "meter-bar";

    const fill = document.createElement("div");
    fill.className = "meter-bar__fill";

    const peak = document.createElement("div");
    peak.className = "meter-bar__peak";

    bar.appendChild(fill);
    bar.appendChild(peak);
    els.meterBars.appendChild(bar);

    meterBarNodes.push({ bar, fill, peak });
  }
}

function renderMeter(spectrum: number[], clipping: boolean, lufs: number | null, rms = 0): void {
  for (let i = 0; i < meterBarNodes.length; i++) {
    const node = meterBarNodes[i];
    if (!node) continue;
    const { fill, peak } = node;
    const rawVal = Math.min(1, Math.max(0, spectrum[i] ?? 0));
    const isQuiet = rawVal < 0.015;

    // Perceptual curve for smooth bar height
    const height = isQuiet ? 2 : 2 + Math.pow(rawVal, 0.65) * 36;
    fill.style.height = `${height.toFixed(1)}px`;
    fill.style.opacity = isQuiet ? "0.35" : "0.95";
    if (rawVal > 0.85) {
      fill.style.background = "var(--hot)";
    } else if (rawVal > 0.55) {
      fill.style.background = "var(--accent)";
    } else {
      fill.style.background = "var(--safe)";
    }

    // Peak-hold decay logic
    const currentPeak = peakHoldLevels[i] ?? 0;
    if (rawVal >= currentPeak) {
      peakHoldLevels[i] = rawVal;
    } else {
      peakHoldLevels[i] = Math.max(0, currentPeak - 0.04);
    }

    const peakVal = peakHoldLevels[i] ?? 0;
    const peakHeight = peakVal < 0.015 ? 2 : 2 + Math.pow(peakVal, 0.65) * 36;
    peak.style.bottom = `${peakHeight.toFixed(1)}px`;
    peak.style.opacity = peakVal > 0.03 ? "0.9" : "0";

    if (peakVal > 0.85) {
      peak.style.background = "var(--hot)";
      peak.style.boxShadow = "0 0 4px rgba(224, 65, 61, 0.8)";
    } else if (peakVal > 0.55) {
      peak.style.background = "var(--accent)";
      peak.style.boxShadow = "0 0 3px rgba(46, 103, 224, 0.6)";
    } else {
      peak.style.background = "var(--safe)";
      peak.style.boxShadow = "0 0 3px rgba(31, 184, 118, 0.6)";
    }
  }

  // Audio-reactive status dot pulsation
  updateStatusDot(els.enabledToggle.checked, rms, clipping);

  clipStreak = clipping ? clipStreak + 1 : Math.max(0, clipStreak - 1);
  els.clipWarning.hidden = clipStreak < 3;

  if (lufs !== null && els.normalizationToggle.checked) {
    els.lufsReadout.textContent = getMessage("lufsReadout", [lufs.toFixed(1)]);
    els.lufsReadout.hidden = false;
  } else {
    els.lufsReadout.hidden = true;
  }
}

function updateGainReadout(gain: number): void {
  const sliderValue = gainToSlider(gain);
  els.gainSlider.value = String(sliderValue);
  const displayPercent = Math.round(sliderValue * 100);
  els.gainPercent.textContent = `${displayPercent}%`;
  const db = gainToDb(gain);
  els.gainDb.textContent = Number.isFinite(db) ? `${db >= 0 ? "+" : ""}${db.toFixed(1)} dB` : "-∞ dB";
  els.gainWarning.hidden = displayPercent <= GAIN_WARNING_PERCENT;
}

const EQ_BAND_KEYS = ["subBass", "bass", "mid", "presence", "treble"] as const;
const EQ_BAND_X = [28, 84, 140, 196, 252];

function updateEqCurve(eq: Record<(typeof EQ_BAND_KEYS)[number], number>): void {
  const cy = 28;
  const scale = 1.5;
  const ys = EQ_BAND_KEYS.map((key) => cy - eq[key] * scale);

  let line = `M0,${cy}`;
  for (let i = 0; i < EQ_BAND_KEYS.length; i++) {
    const isLast = i === EQ_BAND_KEYS.length - 1;
    const x = EQ_BAND_X[i]!;
    const y = ys[i]!;
    const endX = isLast ? 280 : (x + EQ_BAND_X[i + 1]!) / 2;
    const endY = isLast ? cy : (y + ys[i + 1]!) / 2;
    line += ` Q${x},${y} ${endX},${endY}`;
  }

  els.eqCurveLine.setAttribute("d", line);
  els.eqCurveFill.setAttribute("d", `${line} L280,${cy} L0,${cy} Z`);
  els.eqDotSubBass.setAttribute("cy", String(ys[0]));
  els.eqDotBass.setAttribute("cy", String(ys[1]));
  els.eqDotMid.setAttribute("cy", String(ys[2]));
  els.eqDotPresence.setAttribute("cy", String(ys[3]));
  els.eqDotTreble.setAttribute("cy", String(ys[4]));
}

function updateEqReadout(eq: Record<(typeof EQ_BAND_KEYS)[number], number>): void {
  els.eqSubBass.value = String(eq.subBass);
  els.eqBass.value = String(eq.bass);
  els.eqMid.value = String(eq.mid);
  els.eqPresence.value = String(eq.presence);
  els.eqTreble.value = String(eq.treble);
  els.eqSubBassValue.textContent = formatDb(eq.subBass);
  els.eqBassValue.textContent = formatDb(eq.bass);
  els.eqMidValue.textContent = formatDb(eq.mid);
  els.eqPresenceValue.textContent = formatDb(eq.presence);
  els.eqTrebleValue.textContent = formatDb(eq.treble);
  updateEqCurve(eq);
}

function formatDb(value: number): string {
  return `${value > 0 ? "+" : ""}${value}`;
}

function updateStatusDot(enabled: boolean, rms = 0, clipping = false): void {
  els.statusDot.classList.toggle("is-off", !enabled);
  if (!enabled) {
    els.statusDot.classList.remove("is-clipping");
    els.statusDot.style.transform = "scale(1)";
    els.statusDot.style.boxShadow = "none";
    return;
  }

  if (clipping) {
    els.statusDot.classList.add("is-clipping");
    els.statusDot.style.transform = "scale(1.35)";
    els.statusDot.style.boxShadow = "0 0 10px rgba(224, 65, 61, 0.9)";
    return;
  }

  els.statusDot.classList.remove("is-clipping");
  if (rms > 0.003) {
    const energy = Math.min(1, rms * 3.5);
    const scale = (1 + energy * 0.45).toFixed(2);
    const glow = (4 + energy * 8).toFixed(1);
    const alpha = (0.35 + energy * 0.55).toFixed(2);
    els.statusDot.style.transform = `scale(${scale})`;
    els.statusDot.style.boxShadow = `0 0 ${glow}px rgba(31, 184, 118, ${alpha})`;
  } else {
    els.statusDot.style.transform = "scale(1)";
    els.statusDot.style.boxShadow = "0 0 4px rgba(31, 184, 118, 0.35)";
  }
}

function updatePanReadout(pan: number): void {
  els.panSlider.value = String(pan);
  if (Math.abs(pan) < 0.03) {
    els.panValue.textContent = "C";
  } else {
    const percent = Math.round(Math.abs(pan) * 100);
    els.panValue.textContent = `${pan < 0 ? "L" : "R"} ${percent}%`;
  }
}

function populateAdvancedControls(settings: SiteSettings): void {
  els.multibandToggle.checked = settings.multibandCompressor.enabled;
  els.multibandRow.hidden = !settings.multibandCompressor.enabled;
  els.multibandLow.value = String(settings.multibandCompressor.low);
  els.multibandMid.value = String(settings.multibandCompressor.mid);
  els.multibandHigh.value = String(settings.multibandCompressor.high);
  els.multibandLowValue.textContent = `${settings.multibandCompressor.low}%`;
  els.multibandMidValue.textContent = `${settings.multibandCompressor.mid}%`;
  els.multibandHighValue.textContent = `${settings.multibandCompressor.high}%`;

  els.deesserToggle.checked = settings.deEsser.enabled;
  els.deesserRow.hidden = !settings.deEsser.enabled;
  els.deesserAmount.value = String(settings.deEsser.amount);
  els.deesserFrequency.value = String(settings.deEsser.frequency);
  els.deesserAmountValue.textContent = `${settings.deEsser.amount}%`;
  els.deesserFrequencyValue.textContent = `${settings.deEsser.frequency} Hz`;

  els.notchToggle.checked = settings.notchFilter.enabled;
  els.notchRow.hidden = !settings.notchFilter.enabled;
  els.notchFrequency.value = String(settings.notchFilter.frequency);
  els.notchFrequencyValue.textContent = `${settings.notchFilter.frequency} Hz`;

  els.spatialToggle.checked = settings.spatialAudio.enabled;
  els.spatialRow.hidden = !settings.spatialAudio.enabled;
  els.spatialWidth.value = String(settings.spatialAudio.width);
  els.spatialWidthValue.textContent = `${settings.spatialAudio.width}%`;

  els.bassSatToggle.checked = settings.bassSaturator.enabled;
  els.bassSatRow.hidden = !settings.bassSaturator.enabled;
  els.bassSatAmount.value = String(settings.bassSaturator.amount);
  els.bassSatAmountValue.textContent = `${settings.bassSaturator.amount}%`;
}

function updateActivePresetHighlight(settings: SiteSettings): void {
  const matched = AUDIO_PRESETS.find(
    (p) =>
      Math.abs(p.gain - settings.gain) < 0.02 &&
      p.eq.subBass === settings.eq.subBass &&
      p.eq.bass === settings.eq.bass &&
      p.eq.mid === settings.eq.mid &&
      p.eq.presence === settings.eq.presence &&
      p.eq.treble === settings.eq.treble &&
      p.noiseGateEnabled === settings.noiseGateEnabled,
  );
  for (const btn of els.presets) {
    btn.classList.toggle("is-active", btn.dataset.preset === matched?.id);
  }
}

let currentSettings: SiteSettings = { ...DEFAULT_SITE_SETTINGS };
let saveDebounceTimer: number | undefined;

function persistSettingsDebounced(): void {
  if (saveDebounceTimer !== undefined) {
    window.clearTimeout(saveDebounceTimer);
  }
  saveDebounceTimer = window.setTimeout(() => {
    saveDebounceTimer = undefined;
    void setSiteSettings(origin, currentSettings);
  }, 100);
}

function flushPersistSettings(): void {
  if (saveDebounceTimer !== undefined) {
    window.clearTimeout(saveDebounceTimer);
    saveDebounceTimer = undefined;
  }
  void setSiteSettings(origin, currentSettings);
}

async function updateAndSyncSettings(partial: Partial<SiteSettings>, immediatePersist = false): Promise<void> {
  currentSettings = {
    ...currentSettings,
    ...partial,
    eq: partial.eq ? { ...currentSettings.eq, ...partial.eq } : currentSettings.eq,
    multibandCompressor: partial.multibandCompressor
      ? { ...currentSettings.multibandCompressor, ...partial.multibandCompressor }
      : currentSettings.multibandCompressor,
    deEsser: partial.deEsser ? { ...currentSettings.deEsser, ...partial.deEsser } : currentSettings.deEsser,
    notchFilter: partial.notchFilter ? { ...currentSettings.notchFilter, ...partial.notchFilter } : currentSettings.notchFilter,
    spatialAudio: partial.spatialAudio ? { ...currentSettings.spatialAudio, ...partial.spatialAudio } : currentSettings.spatialAudio,
    bassSaturator: partial.bassSaturator ? { ...currentSettings.bassSaturator, ...partial.bassSaturator } : currentSettings.bassSaturator,
  };

  updateActivePresetHighlight(currentSettings);
  await syncSettings(currentSettings);

  if (immediatePersist) {
    flushPersistSettings();
  } else {
    persistSettingsDebounced();
  }
}

async function syncSettings(settings: SiteSettings): Promise<void> {
  if (activeTabId === null) return;
  try {
    await chrome.runtime.sendMessage({
      type: "APPLY_SETTINGS_TO_TAB",
      tabId: activeTabId,
      origin,
      settings,
    } satisfies ExtensionMessage);
  } catch {}
}

async function sendToActiveTab(message: ExtensionMessage): Promise<void> {
  if (activeTabId === null) return;
  try {
    await chrome.tabs.sendMessage(activeTabId, message);
  } catch {}
}

async function applyGain(sliderValue: number): Promise<void> {
  const gain = sliderToGain(sliderValue);
  updateGainReadout(gain);
  await updateAndSyncSettings({ gain });
}

async function applyEq(): Promise<void> {
  const eq = {
    subBass: Number(els.eqSubBass.value),
    bass: Number(els.eqBass.value),
    mid: Number(els.eqMid.value),
    presence: Number(els.eqPresence.value),
    treble: Number(els.eqTreble.value),
  };
  updateEqReadout(eq);
  await updateAndSyncSettings({ eq });
}

async function applyPreset(presetId: string): Promise<void> {
  const preset = AUDIO_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;

  updateGainReadout(preset.gain);
  updateEqReadout(preset.eq);
  els.noiseGateToggle.checked = preset.noiseGateEnabled;
  els.noiseGateRow.hidden = !preset.noiseGateEnabled;
  els.noiseGateThreshold.value = String(preset.noiseGateThreshold);

  await updateAndSyncSettings(
    {
      gain: preset.gain,
      eq: preset.eq,
      noiseGateEnabled: preset.noiseGateEnabled,
      noiseGateThreshold: preset.noiseGateThreshold,
    },
    true,
  );
}

async function applyMultibandCompressor(): Promise<void> {
  const multibandCompressor = {
    enabled: els.multibandToggle.checked,
    low: Number(els.multibandLow.value),
    mid: Number(els.multibandMid.value),
    high: Number(els.multibandHigh.value),
  };
  els.multibandLowValue.textContent = `${multibandCompressor.low}%`;
  els.multibandMidValue.textContent = `${multibandCompressor.mid}%`;
  els.multibandHighValue.textContent = `${multibandCompressor.high}%`;
  await updateAndSyncSettings({ multibandCompressor });
}

async function applyDeEsser(): Promise<void> {
  const deEsser = {
    enabled: els.deesserToggle.checked,
    amount: Number(els.deesserAmount.value),
    frequency: Number(els.deesserFrequency.value),
  };
  els.deesserAmountValue.textContent = `${deEsser.amount}%`;
  els.deesserFrequencyValue.textContent = `${deEsser.frequency} Hz`;
  await updateAndSyncSettings({ deEsser });
}

async function applyNotchFilter(presetFrequency?: number): Promise<void> {
  if (presetFrequency !== undefined) els.notchFrequency.value = String(presetFrequency);
  const notchFilter = {
    enabled: els.notchToggle.checked,
    frequency: Number(els.notchFrequency.value),
  };
  els.notchFrequencyValue.textContent = `${notchFilter.frequency} Hz`;
  await updateAndSyncSettings({ notchFilter });
}

async function applySpatialAudio(): Promise<void> {
  const spatialAudio = {
    enabled: els.spatialToggle.checked,
    width: Number(els.spatialWidth.value),
  };
  els.spatialWidthValue.textContent = `${spatialAudio.width}%`;
  await updateAndSyncSettings({ spatialAudio });
}

async function applyBassSaturator(): Promise<void> {
  const bassSaturator = {
    enabled: els.bassSatToggle.checked,
    amount: Number(els.bassSatAmount.value),
  };
  els.bassSatAmountValue.textContent = `${bassSaturator.amount}%`;
  await updateAndSyncSettings({ bassSaturator });
}

const hasTabCaptureSupport = typeof chrome.tabCapture?.getMediaStreamId === "function";

async function checkDeepCaptureStatus(): Promise<void> {
  if (activeTabId === null) return;
  if (!hasTabCaptureSupport) {
    els.forceCaptureBtn.hidden = true;
    els.captureNote.hidden = true;
    return;
  }
  els.forceCaptureBtn.hidden = false;

  try {
    const response = await chrome.tabs.sendMessage(activeTabId, {
      type: "GET_STATE",
      origin,
    } satisfies ExtensionMessage) as ExtensionMessage | undefined;

    if (response?.type === "STATE_RESPONSE") {
      els.captureNote.hidden = !response.usingDeepCapture;
      if (response.usingDeepCapture) {
        await requestDeepCapture();
      } else {
        await verifyDirectAttachIsAudible();
      }
    }
  } catch {}

  await refreshCaptureActiveLabel();
}

async function verifyDirectAttachIsAudible(): Promise<void> {
  if (activeTabId === null) return;

  let tabAudible = false;
  try {
    const tab = await chrome.tabs.get(activeTabId);
    tabAudible = tab.audible === true;
  } catch {
    return;
  }

  if (!tabAudible) return;

  const samples = await new Promise<number[]>((resolve) => {
    const collected: number[] = [];
    const handler = (message: ExtensionMessage) => {
      if (message.type === "METER_UPDATE" && message.origin === origin) {
        collected.push(message.rms);
        if (collected.length >= 3) {
          chrome.runtime.onMessage.removeListener(handler);
          resolve(collected);
        }
      }
    };
    chrome.runtime.onMessage.addListener(handler);
    window.setTimeout(() => {
      chrome.runtime.onMessage.removeListener(handler);
      resolve(collected);
    }, 1600);
  });

  const maxRms = samples.length > 0 ? Math.max(...samples) : 0;
  if (samples.length >= 2 && maxRms < 0.0004) {
    await logDiagnostic(
      "popup",
      "warn",
      `Tab reports audible=true for ${origin} but local analyser saw ~silence (${samples.length} samples, max rms ${maxRms.toFixed(6)}) — switching to deep capture`,
    );
    els.captureNote.hidden = false;
    await requestDeepCapture();
  }
}

async function refreshCaptureActiveLabel(): Promise<void> {
  if (activeTabId === null) return;
  try {
    const result = (await chrome.runtime.sendMessage({
      type: "IS_CAPTURE_ACTIVE",
      tabId: activeTabId,
    } satisfies ExtensionMessage)) as ExtensionMessage | undefined;
    if (result?.type === "CAPTURE_ACTIVE_RESPONSE") {
      els.forceCaptureBtnLabel.textContent = getMessage(
        result.active ? "forceCaptureBtnActive" : "forceCaptureBtnIdle",
      );
      els.forceCaptureBtn.disabled = result.active;
      if (result.active) els.captureNote.hidden = false;
    }
  } catch {}
}

let resetConfirmTimer: number | undefined;

function clearResetConfirmation(): void {
  if (resetConfirmTimer !== undefined) {
    window.clearTimeout(resetConfirmTimer);
    resetConfirmTimer = undefined;
  }
  els.resetAllBtn.classList.remove("is-confirming");
  const defaultTitle = getMessage("resetAllBtnTitle");
  els.resetAllBtn.title = defaultTitle;
  els.resetAllBtn.setAttribute("aria-label", defaultTitle);
}

async function resetAllSettings(): Promise<void> {
  if (activeTabId === null) return;

  // Two-step inline confirmation instead of window.confirm(), which can close
  // the extension popup prematurely in Firefox.
  if (!els.resetAllBtn.classList.contains("is-confirming")) {
    els.resetAllBtn.classList.add("is-confirming");
    const confirmTitle = getMessage("resetAllConfirmClick");
    els.resetAllBtn.title = confirmTitle;
    els.resetAllBtn.setAttribute("aria-label", confirmTitle);
    resetConfirmTimer = window.setTimeout(clearResetConfirmation, 4000);
    return;
  }

  clearResetConfirmation();
  els.resetAllBtn.disabled = true;
  try {
    const all = await getAllSiteSettings();
    await Promise.all(Object.keys(all).map((o) => removeSiteSettings(o)));

    currentSettings = await getSiteSettings(origin);

    els.enabledToggle.checked = currentSettings.enabled;
    els.limiterToggle.checked = currentSettings.limiterEnabled;
    els.monoToggle.checked = currentSettings.mono;
    updatePanReadout(currentSettings.pan);
    els.noiseGateToggle.checked = currentSettings.noiseGateEnabled;
    els.noiseGateRow.hidden = !currentSettings.noiseGateEnabled;
    els.noiseGateThreshold.value = String(currentSettings.noiseGateThreshold);
    els.normalizationToggle.checked = currentSettings.normalizationEnabled;
    els.normalizationRow.hidden = !currentSettings.normalizationEnabled;
    els.targetLufs.value = String(currentSettings.targetLufs);
    els.targetLufsValue.textContent = String(currentSettings.targetLufs);
    updateGainReadout(currentSettings.gain);
    updateEqReadout(currentSettings.eq);
    populateAdvancedControls(currentSettings);
    updateActivePresetHighlight(currentSettings);
    setControlsDisabled(!currentSettings.enabled);
    updateStatusDot(currentSettings.enabled);
    els.eqDetails.open = false;
    els.effectsDetails.open = false;
    els.advancedDetails.open = false;

    await sendToActiveTab({ type: "SET_ENABLED", origin, enabled: currentSettings.enabled });
    await syncSettings(currentSettings);
    await checkDeepCaptureStatus();
  } finally {
    els.resetAllBtn.disabled = false;
  }
}

async function requestDeepCapture(): Promise<void> {
  if (activeTabId === null || !hasTabCaptureSupport) return;
  els.captureError.hidden = true;
  els.forceCaptureBtn.disabled = true;

  try {
    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId: activeTabId as number }, (id) => {
        if (chrome.runtime.lastError || !id) {
          reject(new Error(chrome.runtime.lastError?.message ?? "no stream id returned"));
          return;
        }
        resolve(id);
      });
    });

    const result = (await chrome.runtime.sendMessage({
      type: "START_CAPTURE_WITH_STREAM_ID",
      tabId: activeTabId,
      origin,
      streamId,
    } satisfies ExtensionMessage)) as ExtensionMessage | undefined;

    if (result?.type === "START_CAPTURE_RESULT" && !result.ok) {
      throw new Error(result.error ?? "unknown error");
    }
  } catch (err) {
    const message = describeError(err);
    els.captureError.textContent = getMessage("captureErrorPrefix", [message]);
    els.captureError.hidden = false;
  }

  await refreshCaptureActiveLabel();
}

async function init(): Promise<void> {
  await initLanguage();
  buildMeterBars();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    els.originLabel.textContent = getMessage("noActiveTab");
    disableControls();
    return;
  }

  activeTabId = tab.id;
  origin = originFromUrl(tab.url);

  if (!/^https?:/.test(tab.url)) {
    els.originLabel.textContent = getMessage("unavailableOnPage");
    disableControls();
    return;
  }

  els.originLabel.textContent = origin;

  currentSettings = await getSiteSettings(origin);
  els.enabledToggle.checked = currentSettings.enabled;
  els.limiterToggle.checked = currentSettings.limiterEnabled;
  els.monoToggle.checked = currentSettings.mono;
  els.panSlider.value = String(currentSettings.pan);
  updatePanReadout(currentSettings.pan);
  els.noiseGateToggle.checked = currentSettings.noiseGateEnabled;
  els.noiseGateRow.hidden = !currentSettings.noiseGateEnabled;
  els.noiseGateThreshold.value = String(currentSettings.noiseGateThreshold);
  els.normalizationToggle.checked = currentSettings.normalizationEnabled;
  els.normalizationRow.hidden = !currentSettings.normalizationEnabled;
  els.targetLufs.value = String(currentSettings.targetLufs);
  els.targetLufsValue.textContent = String(currentSettings.targetLufs);
  updateGainReadout(currentSettings.gain);
  updateEqReadout(currentSettings.eq);
  populateAdvancedControls(currentSettings);
  updateActivePresetHighlight(currentSettings);
  setControlsDisabled(!currentSettings.enabled);
  updateStatusDot(currentSettings.enabled);

  if (
    currentSettings.eq.subBass !== 0 ||
    currentSettings.eq.bass !== 0 ||
    currentSettings.eq.mid !== 0 ||
    currentSettings.eq.presence !== 0 ||
    currentSettings.eq.treble !== 0
  ) {
    els.eqDetails.open = true;
  }
  if (
    !currentSettings.limiterEnabled ||
    currentSettings.noiseGateEnabled ||
    currentSettings.mono ||
    currentSettings.pan !== 0 ||
    currentSettings.normalizationEnabled ||
    currentSettings.spatialAudio.enabled ||
    currentSettings.bassSaturator.enabled
  ) {
    els.effectsDetails.open = true;
  }
  if (currentSettings.multibandCompressor.enabled || currentSettings.deEsser.enabled || currentSettings.notchFilter.enabled) {
    els.advancedDetails.open = true;
  }

  void checkDeepCaptureStatus();

  els.gainSlider.addEventListener("input", () => {
    void applyGain(Number(els.gainSlider.value));
  });

  for (const slider of [els.eqSubBass, els.eqBass, els.eqMid, els.eqPresence, els.eqTreble]) {
    slider.addEventListener("input", () => {
      void applyEq();
    });
  }

  for (const preset of els.presets) {
    preset.addEventListener("click", () => {
      void applyPreset(preset.dataset.preset ?? "normal");
    });
  }

  els.enabledToggle.addEventListener("change", async () => {
    const enabled = els.enabledToggle.checked;
    setControlsDisabled(!enabled);
    updateStatusDot(enabled);
    await updateAndSyncSettings({ enabled }, true);
    await sendToActiveTab({ type: "SET_ENABLED", origin, enabled });
    if (!enabled && activeTabId !== null) {
      await chrome.runtime.sendMessage({ type: "STOP_TAB_CAPTURE", tabId: activeTabId } satisfies ExtensionMessage);
    }
  });

  els.limiterToggle.addEventListener("change", async () => {
    const limiterEnabled = els.limiterToggle.checked;
    await updateAndSyncSettings({ limiterEnabled }, true);
  });

  els.noiseGateToggle.addEventListener("change", async () => {
    const enabled = els.noiseGateToggle.checked;
    els.noiseGateRow.hidden = !enabled;
    const threshold = Number(els.noiseGateThreshold.value);
    await updateAndSyncSettings({ noiseGateEnabled: enabled, noiseGateThreshold: threshold }, true);
  });

  els.noiseGateThreshold.addEventListener("input", async () => {
    const threshold = Number(els.noiseGateThreshold.value);
    await updateAndSyncSettings({ noiseGateThreshold: threshold });
  });

  els.monoToggle.addEventListener("change", async () => {
    const mono = els.monoToggle.checked;
    await updateAndSyncSettings({ mono }, true);
  });

  els.panSlider.addEventListener("input", async () => {
    const pan = Number(els.panSlider.value);
    updatePanReadout(pan);
    await updateAndSyncSettings({ pan });
  });

  els.normalizationToggle.addEventListener("change", async () => {
    const enabled = els.normalizationToggle.checked;
    els.normalizationRow.hidden = !enabled;
    const targetLufs = Number(els.targetLufs.value);
    await updateAndSyncSettings({ normalizationEnabled: enabled, targetLufs }, true);
  });

  els.targetLufs.addEventListener("input", async () => {
    const targetLufs = Number(els.targetLufs.value);
    els.targetLufsValue.textContent = String(targetLufs);
    await updateAndSyncSettings({ targetLufs });
  });

  els.spatialToggle.addEventListener("change", () => {
    els.spatialRow.hidden = !els.spatialToggle.checked;
    void applySpatialAudio();
  });
  els.spatialWidth.addEventListener("input", () => {
    void applySpatialAudio();
  });

  els.bassSatToggle.addEventListener("change", () => {
    els.bassSatRow.hidden = !els.bassSatToggle.checked;
    void applyBassSaturator();
  });
  els.bassSatAmount.addEventListener("input", () => {
    void applyBassSaturator();
  });

  els.multibandToggle.addEventListener("change", () => {
    els.multibandRow.hidden = !els.multibandToggle.checked;
    void applyMultibandCompressor();
  });
  for (const slider of [els.multibandLow, els.multibandMid, els.multibandHigh]) {
    slider.addEventListener("input", () => {
      void applyMultibandCompressor();
    });
  }

  els.deesserToggle.addEventListener("change", () => {
    els.deesserRow.hidden = !els.deesserToggle.checked;
    void applyDeEsser();
  });
  els.deesserAmount.addEventListener("input", () => {
    void applyDeEsser();
  });
  els.deesserFrequency.addEventListener("input", () => {
    void applyDeEsser();
  });

  els.notchToggle.addEventListener("change", () => {
    els.notchRow.hidden = !els.notchToggle.checked;
    void applyNotchFilter();
  });
  els.notchFrequency.addEventListener("input", () => {
    void applyNotchFilter();
  });
  els.notchPreset50.addEventListener("click", () => {
    void applyNotchFilter(50);
  });
  els.notchPreset60.addEventListener("click", () => {
    void applyNotchFilter(60);
  });

  els.guideLink.addEventListener("click", () => {
    void chrome.tabs.create({ url: chrome.runtime.getURL("guide/guide.html") });
  });

  els.optionsLink.addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  els.resetAllBtn.addEventListener("click", () => {
    void resetAllSettings();
  });

  els.langToggle.addEventListener("click", () => {
    void toggleLanguage();
  });

  els.forceCaptureBtn.addEventListener("click", () => {
    void requestDeepCapture();
  });

  window.addEventListener("keydown", (event) => {
    const isUp =
      (event.code === "ArrowUp" || event.key === "ArrowUp" || event.key === "Up") &&
      (event.altKey || event.target === els.gainSlider);
    const isDown =
      (event.code === "ArrowDown" || event.key === "ArrowDown" || event.key === "Down") &&
      (event.altKey || event.target === els.gainSlider);

    if (isUp || isDown) {
      if (event.altKey) event.preventDefault();
      const current = Number(els.gainSlider.value);
      const next = isUp ? Math.min(5, current + 0.25) : Math.max(0, current - 0.25);
      els.gainSlider.value = String(next);
      void applyGain(next);
    }
  });

  chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
    if (message.type === "METER_UPDATE" && message.origin === origin) {
      renderMeter(message.spectrum, message.clipping, message.lufs, message.rms);
    }
  });
}

function setControlsDisabled(disabled: boolean): void {
  els.gainSlider.disabled = disabled;
  els.limiterToggle.disabled = disabled;
  els.noiseGateToggle.disabled = disabled;
  els.noiseGateThreshold.disabled = disabled;
  els.monoToggle.disabled = disabled;
  els.panSlider.disabled = disabled;
  els.normalizationToggle.disabled = disabled;
  els.targetLufs.disabled = disabled;
  els.spatialToggle.disabled = disabled;
  els.spatialWidth.disabled = disabled;
  els.bassSatToggle.disabled = disabled;
  els.bassSatAmount.disabled = disabled;
  els.eqSubBass.disabled = disabled;
  els.eqBass.disabled = disabled;
  els.eqMid.disabled = disabled;
  els.eqPresence.disabled = disabled;
  els.eqTreble.disabled = disabled;
  els.multibandToggle.disabled = disabled;
  els.multibandLow.disabled = disabled;
  els.multibandMid.disabled = disabled;
  els.multibandHigh.disabled = disabled;
  els.deesserToggle.disabled = disabled;
  els.deesserAmount.disabled = disabled;
  els.deesserFrequency.disabled = disabled;
  els.notchToggle.disabled = disabled;
  els.notchFrequency.disabled = disabled;
  els.notchPreset50.disabled = disabled;
  els.notchPreset60.disabled = disabled;
  for (const preset of els.presets) preset.disabled = disabled;
}

function disableControls(): void {
  setControlsDisabled(true);
  els.enabledToggle.disabled = true;
  els.forceCaptureBtn.hidden = true;
  updateStatusDot(false);
}

void init();