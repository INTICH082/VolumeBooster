import { getSiteSettings, setSiteSettings } from "../lib/storage";
import { gainToDb, originFromUrl, type ExtensionMessage } from "../lib/types";

const METER_BAR_COUNT = 28;

const els = {
  enabledToggle: document.getElementById("enabled-toggle") as HTMLInputElement,
  limiterToggle: document.getElementById("limiter-toggle") as HTMLInputElement,
  originLabel: document.getElementById("origin-label") as HTMLElement,
  gainSlider: document.getElementById("gain-slider") as HTMLInputElement,
  gainPercent: document.getElementById("gain-percent") as HTMLElement,
  gainDb: document.getElementById("gain-db") as HTMLElement,
  meterBars: document.getElementById("meter-bars") as HTMLElement,
  clipWarning: document.getElementById("clip-warning") as HTMLElement,
  optionsLink: document.getElementById("options-link") as HTMLButtonElement,
  presets: Array.from(document.querySelectorAll<HTMLButtonElement>(".preset")),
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

function renderMeter(rms: number, clipping: boolean): void {
  const bars = els.meterBars.children;
  const activeCount = Math.round(Math.min(1, rms * 2.4) * METER_BAR_COUNT);
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i] as HTMLElement;
    const isActive = i < activeCount;
    const ratio = i / METER_BAR_COUNT;
    bar.style.height = isActive ? `${8 + ratio * 26}px` : "3px";
    bar.style.background = !isActive
      ? "var(--line)"
      : ratio > 0.82
        ? "var(--hot)"
        : ratio > 0.55
          ? "var(--accent)"
          : "var(--safe)";
  }

  clipStreak = clipping ? clipStreak + 1 : Math.max(0, clipStreak - 1);
  els.clipWarning.hidden = clipStreak < 3;
}

function updateGainReadout(gain: number): void {
  els.gainSlider.value = String(gain);
  els.gainPercent.textContent = `${Math.round(gain * 100)}%`;
  const db = gainToDb(gain);
  els.gainDb.textContent = Number.isFinite(db) ? `${db >= 0 ? "+" : ""}${db.toFixed(1)} dB` : "-∞ dB";

  for (const preset of els.presets) {
    const presetGain = Number(preset.dataset.gain);
    preset.classList.toggle("is-active", Math.abs(presetGain - gain) < 0.02);
  }
}

async function sendToActiveTab(message: ExtensionMessage): Promise<void> {
  if (activeTabId === null) return;
  try {
    await chrome.tabs.sendMessage(activeTabId, message);
  } catch {}
}

async function applyGain(gain: number): Promise<void> {
  updateGainReadout(gain);
  await setSiteSettings(origin, { gain });
  await sendToActiveTab({ type: "SET_GAIN", origin, gain });
}

async function init(): Promise<void> {
  buildMeterBars();

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) {
    els.originLabel.textContent = "Нет активной вкладки";
    disableControls();
    return;
  }

  activeTabId = tab.id;
  origin = originFromUrl(tab.url);

  if (!/^https?:/.test(tab.url)) {
    els.originLabel.textContent = "Недоступно на этой странице";
    disableControls();
    return;
  }

  els.originLabel.textContent = origin;

  const settings = await getSiteSettings(origin);
  els.enabledToggle.checked = settings.enabled;
  els.limiterToggle.checked = settings.limiterEnabled;
  updateGainReadout(settings.gain);
  setControlsDisabled(!settings.enabled);

  els.gainSlider.addEventListener("input", () => {
    void applyGain(Number(els.gainSlider.value));
  });

  for (const preset of els.presets) {
    preset.addEventListener("click", () => {
      void applyGain(Number(preset.dataset.gain));
    });
  }

  els.enabledToggle.addEventListener("change", async () => {
    const enabled = els.enabledToggle.checked;
    setControlsDisabled(!enabled);
    await setSiteSettings(origin, { enabled });
    await sendToActiveTab({ type: "SET_ENABLED", origin, enabled });
  });

  els.limiterToggle.addEventListener("change", async () => {
    const limiterEnabled = els.limiterToggle.checked;
    await setSiteSettings(origin, { limiterEnabled });
    await sendToActiveTab({ type: "SET_LIMITER", origin, limiterEnabled });
  });

  els.optionsLink.addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  chrome.runtime.onMessage.addListener((message: ExtensionMessage) => {
    if (message.type === "METER_UPDATE" && message.origin === origin) {
      renderMeter(message.rms, message.clipping);
    }
  });
}

function setControlsDisabled(disabled: boolean): void {
  els.gainSlider.disabled = disabled;
  els.limiterToggle.disabled = disabled;
  for (const preset of els.presets) preset.disabled = disabled;
}

function disableControls(): void {
  setControlsDisabled(true);
  els.enabledToggle.disabled = true;
}

void init();