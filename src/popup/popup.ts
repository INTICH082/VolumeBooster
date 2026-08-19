import { getAllSiteSettings, getSiteSettings, removeSiteSettings, setSiteSettings } from "../lib/storage";
import { AUDIO_PRESETS, SPECTRUM_BAND_COUNT, gainToDb, originFromUrl, type ExtensionMessage, type SiteSettings } from "../lib/types";
import { logDiagnostic, describeError } from "../lib/diagnostics";

const METER_BAR_COUNT = SPECTRUM_BAND_COUNT;

function applyI18n(): void {
  document.documentElement.lang = chrome.i18n.getUILanguage().split("-")[0] ?? "en";

  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = chrome.i18n.getMessage(key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => {
    const key = el.dataset.i18nTitle;
    if (key) el.title = chrome.i18n.getMessage(key);
  });
  document.querySelectorAll<HTMLElement>("[data-i18n-aria-label]").forEach((el) => {
    const key = el.dataset.i18nAriaLabel;
    if (key) el.setAttribute("aria-label", chrome.i18n.getMessage(key));
  });
}

function buildPresetButtons(): HTMLButtonElement[] {
  const container = document.getElementById("presets") as HTMLElement;
  container.innerHTML = "";
  return AUDIO_PRESETS.map((preset) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset";
    btn.dataset.preset = preset.id;
    btn.title = chrome.i18n.getMessage(preset.descriptionKey);
    btn.textContent = chrome.i18n.getMessage(preset.labelKey);
    container.appendChild(btn);
    return btn;
  });
}

applyI18n();

const els = {
  enabledToggle: document.getElementById("enabled-toggle") as HTMLInputElement,
  statusDot: document.getElementById("status-dot") as HTMLElement,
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
  eqBass: document.getElementById("eq-bass") as HTMLInputElement,
  eqMid: document.getElementById("eq-mid") as HTMLInputElement,
  eqTreble: document.getElementById("eq-treble") as HTMLInputElement,
  eqBassValue: document.getElementById("eq-bass-value") as HTMLOutputElement,
  eqMidValue: document.getElementById("eq-mid-value") as HTMLOutputElement,
  eqTrebleValue: document.getElementById("eq-treble-value") as HTMLOutputElement,
  eqCurveLine: document.getElementById("eq-curve-line") as unknown as SVGPathElement,
  eqCurveFill: document.getElementById("eq-curve-fill") as unknown as SVGPathElement,
  eqDotBass: document.getElementById("eq-dot-bass") as unknown as SVGCircleElement,
  eqDotMid: document.getElementById("eq-dot-mid") as unknown as SVGCircleElement,
  eqDotTreble: document.getElementById("eq-dot-treble") as unknown as SVGCircleElement,
  meterBars: document.getElementById("meter-bars") as HTMLElement,
  clipWarning: document.getElementById("clip-warning") as HTMLElement,
  optionsLink: document.getElementById("options-link") as HTMLButtonElement,
  resetAllBtn: document.getElementById("reset-all-btn") as HTMLButtonElement,
  presets: buildPresetButtons(),
};

let activeTabId: number | null = null;
let origin = "";
let clipStreak = 0;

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
    els.lufsReadout.textContent = chrome.i18n.getMessage("lufsReadout", [lufs.toFixed(1)]);
    els.lufsReadout.hidden = false;
  } else {
    els.lufsReadout.hidden = true;
  }
}

function updateGainReadout(gain: number): void {
  els.gainSlider.value = String(gain);
  els.gainPercent.textContent = `${Math.round(gain * 100)}%`;
  const db = gainToDb(gain);
  els.gainDb.textContent = Number.isFinite(db) ? `${db >= 0 ? "+" : ""}${db.toFixed(1)} dB` : "-∞ dB";
}

function updateEqCurve(eq: { bass: number; mid: number; treble: number }): void {
  const cy = 28;
  const scale = 1.5;
  const yB = cy - eq.bass * scale;
  const yM = cy - eq.mid * scale;
  const yT = cy - eq.treble * scale;

  const line = `M0,${cy} Q36,${yB} 88,${(yB + yM) / 2} Q140,${yM} 192,${(yM + yT) / 2} Q244,${yT} 280,${cy}`;
  els.eqCurveLine.setAttribute("d", line);
  els.eqCurveFill.setAttribute("d", `${line} L280,${cy} L0,${cy} Z`);
  els.eqDotBass.setAttribute("cy", String(yB));
  els.eqDotMid.setAttribute("cy", String(yM));
  els.eqDotTreble.setAttribute("cy", String(yT));
}

function updateEqReadout(eq: { bass: number; mid: number; treble: number }): void {
  els.eqBass.value = String(eq.bass);
  els.eqMid.value = String(eq.mid);
  els.eqTreble.value = String(eq.treble);
  els.eqBassValue.textContent = formatDb(eq.bass);
  els.eqMidValue.textContent = formatDb(eq.mid);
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

function updateActivePresetHighlight(settings: SiteSettings): void {
  const matched = AUDIO_PRESETS.find(
    (p) =>
      Math.abs(p.gain - settings.gain) < 0.02 &&
      p.eq.bass === settings.eq.bass &&
      p.eq.mid === settings.eq.mid &&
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

async function applyGain(gain: number): Promise<void> {
  updateGainReadout(gain);
  const updated = await setSiteSettings(origin, { gain });
  updateActivePresetHighlight(updated);
  await syncSettings(updated);
}

async function applyEq(): Promise<void> {
  const eq = {
    bass: Number(els.eqBass.value),
    mid: Number(els.eqMid.value),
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
      els.forceCaptureBtnLabel.textContent = chrome.i18n.getMessage(
        result.active ? "forceCaptureBtnActive" : "forceCaptureBtnIdle",
      );
      els.forceCaptureBtn.disabled = result.active;
      if (result.active) els.captureNote.hidden = false;
    }
  } catch {}
}

async function resetAllSettings(): Promise<void> {
  if (activeTabId === null) return;

  const confirmed = window.confirm(chrome.i18n.getMessage("optionsResetAllConfirm"));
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
    updateActivePresetHighlight(settings);
    setControlsDisabled(!settings.enabled);
    updateStatusDot(settings.enabled);
    els.eqDetails.open = false;
    els.effectsDetails.open = false;

    await syncSettings(settings);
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
    els.captureError.textContent = chrome.i18n.getMessage("captureErrorPrefix", [message]);
    els.captureError.hidden = false;
  }

  await refreshCaptureActiveLabel();
}

async function init(): Promise<void> {
  buildMeterBars();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    els.originLabel.textContent = chrome.i18n.getMessage("noActiveTab");
    disableControls();
    return;
  }

  activeTabId = tab.id;
  origin = originFromUrl(tab.url);

  if (!/^https?:/.test(tab.url)) {
    els.originLabel.textContent = chrome.i18n.getMessage("unavailableOnPage");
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
  updateActivePresetHighlight(settings);
  setControlsDisabled(!settings.enabled);
  updateStatusDot(settings.enabled);

  if (settings.eq.bass !== 0 || settings.eq.mid !== 0 || settings.eq.treble !== 0) {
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

  void checkDeepCaptureStatus();

  els.gainSlider.addEventListener("input", () => {
    void applyGain(Number(els.gainSlider.value));
  });

  for (const slider of [els.eqBass, els.eqMid, els.eqTreble]) {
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

  els.optionsLink.addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  els.resetAllBtn.addEventListener("click", () => {
    void resetAllSettings();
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
  els.eqBass.disabled = disabled;
  els.eqMid.disabled = disabled;
  els.eqTreble.disabled = disabled;
  for (const preset of els.presets) preset.disabled = disabled;
}

function disableControls(): void {
  setControlsDisabled(true);
  els.enabledToggle.disabled = true;
  els.forceCaptureBtn.hidden = true;
  updateStatusDot(false);
}

void init();