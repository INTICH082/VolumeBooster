import { getAllSiteSettings, getGlobalSettings, getSiteSettings, removeSiteSettings, setGlobalSettings, setSiteSettings } from "../lib/storage";
import {
  AUDIO_PRESETS,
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
  container.innerHTML = "";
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
  optionsLink: document.getElementById("options-link") as HTMLButtonElement,
  resetAllBtn: document.getElementById("reset-all-btn") as HTMLButtonElement,
  presets: buildPresetButtons(),
};

let activeTabId: number | null = null;
let origin = "";
let clipStreak = 0;
let currentLanguage: SupportedLocale = resolveEffectiveLocale("auto");

function updateLangToggleIcon(lang: SupportedLocale): void {
  // Shows the flag of the language a click will switch TO (not the current one) — a common,
  // intuitive convention for a two-way language toggle.
  els.langToggleFlag.textContent = lang === "ru" ? "🇬🇧" : "🇷🇺";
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

function buildMeterBars(): void {
  els.meterBars.innerHTML = "";
  for (let i = 0; i < METER_BAR_COUNT; i++) {
    const bar = document.createElement("div");
    bar.className = "meter-bar";
    els.meterBars.appendChild(bar);
  }
}

function renderMeter(spectrum: number[], clipping: boolean, lufs: number | null): void {
  const bars = els.meterBars.children;
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i] as HTMLElement;
    const value = Math.min(1, Math.max(0, spectrum[i] ?? 0));
    // A gentle perceptual curve (sqrt-ish) keeps quiet/mid-level detail visible instead of
    // everything below ~40% amplitude collapsing to a sliver.
    const height = 2 + Math.pow(value, 0.65) * 38;
    bar.style.height = `${height.toFixed(1)}px`;
    bar.style.background =
      value < 0.015
        ? "var(--line)"
        : value > 0.82
          ? "var(--hot)"
          : value > 0.55
            ? "var(--accent)"
            : "var(--safe)";
  }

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

function updateStatusDot(enabled: boolean): void {
  els.statusDot.classList.toggle("is-off", !enabled);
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
  const updated = await setSiteSettings(origin, { gain });
  updateActivePresetHighlight(updated);
  await syncSettings(updated);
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
  const updated = await setSiteSettings(origin, { eq });
  updateActivePresetHighlight(updated);
  await syncSettings(updated);
}

async function applyPreset(presetId: string): Promise<void> {
  const preset = AUDIO_PRESETS.find((p) => p.id === presetId);
  if (!preset) return;

  const updated = await setSiteSettings(origin, {
    gain: preset.gain,
    eq: preset.eq,
    noiseGateEnabled: preset.noiseGateEnabled,
    noiseGateThreshold: preset.noiseGateThreshold,
  });

  updateGainReadout(updated.gain);
  updateEqReadout(updated.eq);
  els.noiseGateToggle.checked = updated.noiseGateEnabled;
  els.noiseGateRow.hidden = !updated.noiseGateEnabled;
  els.noiseGateThreshold.value = String(updated.noiseGateThreshold);
  updateActivePresetHighlight(updated);

  await syncSettings(updated);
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
  const updated = await setSiteSettings(origin, { multibandCompressor });
  await syncSettings(updated);
}

async function applyDeEsser(): Promise<void> {
  const deEsser = {
    enabled: els.deesserToggle.checked,
    amount: Number(els.deesserAmount.value),
    frequency: Number(els.deesserFrequency.value),
  };
  els.deesserAmountValue.textContent = `${deEsser.amount}%`;
  els.deesserFrequencyValue.textContent = `${deEsser.frequency} Hz`;
  const updated = await setSiteSettings(origin, { deEsser });
  await syncSettings(updated);
}

async function applyNotchFilter(presetFrequency?: number): Promise<void> {
  if (presetFrequency !== undefined) els.notchFrequency.value = String(presetFrequency);
  const notchFilter = {
    enabled: els.notchToggle.checked,
    frequency: Number(els.notchFrequency.value),
  };
  els.notchFrequencyValue.textContent = `${notchFilter.frequency} Hz`;
  const updated = await setSiteSettings(origin, { notchFilter });
  await syncSettings(updated);
}

async function checkDeepCaptureStatus(): Promise<void> {
  if (activeTabId === null) return;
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

async function resetAllSettings(): Promise<void> {
  if (activeTabId === null) return;

  const confirmed = window.confirm(getMessage("optionsResetAllConfirm"));
  if (!confirmed) return;

  els.resetAllBtn.disabled = true;
  try {
    const all = await getAllSiteSettings();
    await Promise.all(Object.keys(all).map((o) => removeSiteSettings(o)));

    const settings = await getSiteSettings(origin);

    els.enabledToggle.checked = settings.enabled;
    els.limiterToggle.checked = settings.limiterEnabled;
    els.monoToggle.checked = settings.mono;
    updatePanReadout(settings.pan);
    els.noiseGateToggle.checked = settings.noiseGateEnabled;
    els.noiseGateRow.hidden = !settings.noiseGateEnabled;
    els.noiseGateThreshold.value = String(settings.noiseGateThreshold);
    els.normalizationToggle.checked = settings.normalizationEnabled;
    els.normalizationRow.hidden = !settings.normalizationEnabled;
    els.targetLufs.value = String(settings.targetLufs);
    els.targetLufsValue.textContent = String(settings.targetLufs);
    updateGainReadout(settings.gain);
    updateEqReadout(settings.eq);
    populateAdvancedControls(settings);
    updateActivePresetHighlight(settings);
    setControlsDisabled(!settings.enabled);
    updateStatusDot(settings.enabled);
    els.eqDetails.open = false;
    els.effectsDetails.open = false;
    els.advancedDetails.open = false;

    await sendToActiveTab({ type: "SET_ENABLED", origin, enabled: settings.enabled });
    await syncSettings(settings);
    await checkDeepCaptureStatus();
  } finally {
    els.resetAllBtn.disabled = false;
  }
}

async function requestDeepCapture(): Promise<void> {
  if (activeTabId === null) return;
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

  const settings = await getSiteSettings(origin);
  els.enabledToggle.checked = settings.enabled;
  els.limiterToggle.checked = settings.limiterEnabled;
  els.monoToggle.checked = settings.mono;
  els.panSlider.value = String(settings.pan);
  updatePanReadout(settings.pan);
  els.noiseGateToggle.checked = settings.noiseGateEnabled;
  els.noiseGateRow.hidden = !settings.noiseGateEnabled;
  els.noiseGateThreshold.value = String(settings.noiseGateThreshold);
  els.normalizationToggle.checked = settings.normalizationEnabled;
  els.normalizationRow.hidden = !settings.normalizationEnabled;
  els.targetLufs.value = String(settings.targetLufs);
  els.targetLufsValue.textContent = String(settings.targetLufs);
  updateGainReadout(settings.gain);
  updateEqReadout(settings.eq);
  populateAdvancedControls(settings);
  updateActivePresetHighlight(settings);
  setControlsDisabled(!settings.enabled);
  updateStatusDot(settings.enabled);

  if (
    settings.eq.subBass !== 0 ||
    settings.eq.bass !== 0 ||
    settings.eq.mid !== 0 ||
    settings.eq.presence !== 0 ||
    settings.eq.treble !== 0
  ) {
    els.eqDetails.open = true;
  }
  if (
    !settings.limiterEnabled ||
    settings.noiseGateEnabled ||
    settings.mono ||
    settings.pan !== 0 ||
    settings.normalizationEnabled
  ) {
    els.effectsDetails.open = true;
  }
  if (settings.multibandCompressor.enabled || settings.deEsser.enabled || settings.notchFilter.enabled) {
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
    await setSiteSettings(origin, { enabled });
    await sendToActiveTab({ type: "SET_ENABLED", origin, enabled });
    if (!enabled && activeTabId !== null) {
      await chrome.runtime.sendMessage({ type: "STOP_TAB_CAPTURE", tabId: activeTabId } satisfies ExtensionMessage);
    }
  });

  els.limiterToggle.addEventListener("change", async () => {
    const limiterEnabled = els.limiterToggle.checked;
    const updated = await setSiteSettings(origin, { limiterEnabled });
    await syncSettings(updated);
  });

  els.noiseGateToggle.addEventListener("change", async () => {
    const enabled = els.noiseGateToggle.checked;
    els.noiseGateRow.hidden = !enabled;
    const threshold = Number(els.noiseGateThreshold.value);
    const updated = await setSiteSettings(origin, { noiseGateEnabled: enabled, noiseGateThreshold: threshold });
    await syncSettings(updated);
  });

  els.noiseGateThreshold.addEventListener("input", async () => {
    const threshold = Number(els.noiseGateThreshold.value);
    const updated = await setSiteSettings(origin, { noiseGateThreshold: threshold });
    await syncSettings(updated);
  });

  els.monoToggle.addEventListener("change", async () => {
    const mono = els.monoToggle.checked;
    const updated = await setSiteSettings(origin, { mono });
    await syncSettings(updated);
  });

  els.panSlider.addEventListener("input", async () => {
    const pan = Number(els.panSlider.value);
    updatePanReadout(pan);
    const updated = await setSiteSettings(origin, { pan });
    await syncSettings(updated);
  });

  els.normalizationToggle.addEventListener("change", async () => {
    const enabled = els.normalizationToggle.checked;
    els.normalizationRow.hidden = !enabled;
    const targetLufs = Number(els.targetLufs.value);
    const updated = await setSiteSettings(origin, { normalizationEnabled: enabled, targetLufs });
    await syncSettings(updated);
  });

  els.targetLufs.addEventListener("input", async () => {
    const targetLufs = Number(els.targetLufs.value);
    els.targetLufsValue.textContent = String(targetLufs);
    const updated = await setSiteSettings(origin, { targetLufs });
    await syncSettings(updated);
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

  chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
    if (message.type === "METER_UPDATE" && message.origin === origin) {
      renderMeter(message.spectrum, message.clipping, message.lufs);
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