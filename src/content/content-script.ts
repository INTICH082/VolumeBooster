import { AudioBooster } from "../lib/audio-booster";
import { getSiteSettings, setSiteSettings } from "../lib/storage";
import {
  gainToDb,
  gainToSlider,
  sliderToGain,
  originFromUrl,
  type ExtensionMessage,
  type SiteSettings,
} from "../lib/types";

let tabOrigin = originFromUrl(location.href);

let booster: AudioBooster | null = null;
let meterInterval: number | undefined;
let currentEnabled = true;
let hintSent = false;
let usingDeepCapture = false;

let osdContainer: HTMLDivElement | null = null;
let osdValueEl: HTMLElement | null = null;
let osdBarEl: HTMLElement | null = null;
let osdIconEl: HTMLElement | null = null;
let osdDbEl: HTMLElement | null = null;
let osdHideTimer: number | undefined;

function ensureOsd(): void {
  if (osdContainer) return;
  if (!document.body && !document.documentElement) return;

  const host = document.createElement("div");
  host.id = "sound-enhancer-osd-host";
  host.style.position = "fixed";
  host.style.top = "0";
  host.style.left = "0";
  host.style.width = "100%";
  host.style.height = "0";
  host.style.overflow = "visible";
  host.style.zIndex = "2147483647";
  host.style.pointerEvents = "none";

  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      .se-osd {
        position: fixed;
        top: 28px;
        left: 50%;
        transform: translateX(-50%) translateY(-14px) scale(0.96);
        background: rgba(15, 18, 26, 0.88);
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
        border: 1px solid rgba(255, 255, 255, 0.12);
        box-shadow: 0 12px 36px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(0,0,0,0.2);
        border-radius: 14px;
        padding: 10px 18px;
        color: #f1f5f9;
        display: flex;
        flex-direction: column;
        gap: 6px;
        min-width: 170px;
        opacity: 0;
        transition: opacity 0.22s cubic-bezier(0.16, 1, 0.3, 1), transform 0.22s cubic-bezier(0.16, 1, 0.3, 1);
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        box-sizing: border-box;
      }
      .se-osd.is-visible {
        opacity: 1;
        transform: translateX(-50%) translateY(0) scale(1);
      }
      .se-osd-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .se-osd-left {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .se-osd-icon {
        font-size: 16px;
        line-height: 1;
      }
      .se-osd-title {
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: #94a3b8;
      }
      .se-osd-val-box {
        display: flex;
        align-items: baseline;
        gap: 4px;
      }
      .se-osd-value {
        font-size: 15px;
        font-weight: 700;
        color: #10b981;
        font-variant-numeric: tabular-nums;
      }
      .se-osd-value.is-high {
        color: #f59e0b;
      }
      .se-osd-value.is-max {
        color: #ef4444;
      }
      .se-osd-db {
        font-size: 10px;
        color: #64748b;
        font-variant-numeric: tabular-nums;
      }
      .se-osd-track {
        background: rgba(255, 255, 255, 0.12);
        height: 5px;
        border-radius: 3px;
        overflow: hidden;
        width: 100%;
      }
      .se-osd-fill {
        height: 100%;
        border-radius: 3px;
        background: #10b981;
        width: 20%;
        transition: width 0.08s ease-out, background-color 0.15s ease;
      }
      .se-osd-fill.is-high {
        background: #f59e0b;
      }
      .se-osd-fill.is-max {
        background: #ef4444;
      }
    </style>
    <div class="se-osd" id="osd">
      <div class="se-osd-top">
        <div class="se-osd-left">
          <span class="se-osd-icon" id="osd-icon">🔊</span>
          <span class="se-osd-title">Sound Booster</span>
        </div>
        <div class="se-osd-val-box">
          <span class="se-osd-value" id="osd-val">100%</span>
          <span class="se-osd-db" id="osd-db">+0 dB</span>
        </div>
      </div>
      <div class="se-osd-track">
        <div class="se-osd-fill" id="osd-fill"></div>
      </div>
    </div>
  `;

  (document.body || document.documentElement).appendChild(host);
  osdContainer = shadow.getElementById("osd") as HTMLDivElement;
  osdValueEl = shadow.getElementById("osd-val");
  osdBarEl = shadow.getElementById("osd-fill");
  osdIconEl = shadow.getElementById("osd-icon");
  osdDbEl = shadow.getElementById("osd-db");
}

function showOsd(gain: number, enabled: boolean): void {
  ensureOsd();
  if (!osdContainer || !osdValueEl || !osdBarEl || !osdIconEl || !osdDbEl) return;

  const sliderVal = gainToSlider(gain);
  const percent = Math.round(sliderVal * 100);
  const db = gainToDb(gain);
  const fillPct = Math.min(100, Math.max(0, (sliderVal / 5) * 100));

  if (!enabled) {
    osdIconEl.textContent = "🔇";
    osdValueEl.textContent = "OFF";
    osdValueEl.className = "se-osd-value";
    osdDbEl.textContent = "";
    osdBarEl.style.width = "0%";
  } else {
    osdIconEl.textContent = percent === 0 ? "🔈" : percent > 300 ? "🔊" : "🔉";
    osdValueEl.textContent = `${percent}%`;
    osdDbEl.textContent = db === -Infinity ? "-∞ dB" : `${db >= 0 ? "+" : ""}${db.toFixed(1)} dB`;
    osdBarEl.style.width = `${fillPct}%`;

    const isHigh = percent > 250 && percent <= 350;
    const isMax = percent > 350;

    osdValueEl.className = `se-osd-value${isMax ? " is-max" : isHigh ? " is-high" : ""}`;
    osdBarEl.className = `se-osd-fill${isMax ? " is-max" : isHigh ? " is-high" : ""}`;
  }

  osdContainer.classList.add("is-visible");

  if (osdHideTimer !== undefined) {
    window.clearTimeout(osdHideTimer);
  }
  osdHideTimer = window.setTimeout(() => {
    osdHideTimer = undefined;
    osdContainer?.classList.remove("is-visible");
  }, 1300);
}

async function resolveTabOrigin(): Promise<void> {
  try {
    const response = (await chrome.runtime.sendMessage({ type: "GET_TAB_ORIGIN" } satisfies ExtensionMessage)) as
      | ExtensionMessage
      | undefined;
    if (response?.type === "TAB_ORIGIN_RESPONSE" && response.origin) {
      tabOrigin = response.origin;
    }
  } catch {}
}

function findMediaElements(): HTMLMediaElement[] {
  const found: HTMLMediaElement[] = [];
  const visited = new Set<Element | ShadowRoot>();

  function walk(root: Element | ShadowRoot | Document): void {
    if (root instanceof Element || root instanceof ShadowRoot) {
      if (visited.has(root)) return;
      visited.add(root);
    }

    root.querySelectorAll("audio, video").forEach((el) => {
      found.push(el as HTMLMediaElement);
    });

    root.querySelectorAll("*").forEach((el) => {
      if (el.shadowRoot) walk(el.shadowRoot);
    });
  }

  walk(document);
  return found;
}

function ensureBooster(settings: SiteSettings): AudioBooster {
  if (!booster) {
    booster = new AudioBooster(
      settings.gain,
      settings.limiterEnabled,
      settings.eq,
      settings.multibandCompressor,
      settings.deEsser,
      settings.notchFilter,
      settings.spatialAudio,
      settings.bassSaturator,
    );
    booster.setPan(settings.pan);
    booster.setMono(settings.mono);
    if (settings.noiseGateEnabled) {
      void booster.setNoiseGateEnabled(true, settings.noiseGateThreshold);
    }
    if (settings.normalizationEnabled) {
      void booster.setNormalizationEnabled(true, settings.targetLufs);
    }
  }
  return booster;
}

async function attachAll(settings: SiteSettings): Promise<void> {
  const elements = findMediaElements();
  if (elements.length === 0 && !booster) return;

  const instance = ensureBooster(settings);
  await instance.resume();
  armGestureResume(instance);

  let attachedCount = 0;
  let attachFailures = 0;
  for (const el of elements) {
    const ok = instance.attach(el);
    if (ok) attachedCount++;
    else attachFailures++;
  }

  if (attachedCount > 0) {
    usingDeepCapture = false;
    if (currentEnabled) startMeterReporting();
    chrome.runtime.sendMessage<ExtensionMessage>({
      type: "CONTENT_ATTACHED",
      origin: tabOrigin,
      elementCount: attachedCount,
    }).catch(() => {});
  }

  const cannotAttachAnything = attachFailures > 0 && attachedCount === 0 && elements.length > 0;
  if (cannotAttachAnything) {
    triggerDeepCaptureHint();
  }
}

function triggerDeepCaptureHint(): void {
  usingDeepCapture = true;
  // Real audio processing (and meter readings) will now happen in the offscreen document's
  // AudioBooster instance, not in this orphaned one (nothing is attached to it). Stop reporting
  // our own meter so the popup doesn't get stuck showing a flat/zero level.
  stopMeterReporting();
  if (hintSent) return;
  hintSent = true;
  chrome.runtime.sendMessage({ type: "REQUEST_TAB_CAPTURE_HINT", origin: tabOrigin }).catch(() => {});
}

let gestureResumeArmed = false;

function armGestureResume(instance: AudioBooster): void {
  if (gestureResumeArmed) return;
  gestureResumeArmed = true;

  const retry = () => {
    void instance.resume();
    document.removeEventListener("click", retry, true);
    document.removeEventListener("keydown", retry, true);
  };
  document.addEventListener("click", retry, true);
  document.addEventListener("keydown", retry, true);
}

function startMeterReporting(): void {
  if (usingDeepCapture) return;
  if (meterInterval !== undefined) return;
  meterInterval = window.setInterval(() => {
    if (!booster || !currentEnabled) return;
    const reading = booster.readMeter();
    chrome.runtime.sendMessage<ExtensionMessage>({
      type: "METER_UPDATE",
      origin: tabOrigin,
      peak: reading.peak,
      rms: reading.rms,
      clipping: reading.clipping,
      lufs: booster.getCurrentLufs(),
      spectrum: booster.readSpectrum(),
    }).catch(() => {});
  }, 200);
}

function stopMeterReporting(): void {
  if (meterInterval !== undefined) {
    window.clearInterval(meterInterval);
    meterInterval = undefined;
  }
}

const IDLE_SUSPEND_TICKS = 6;
const IDLE_CHECK_INTERVAL_MS = 5000;
let idleTicks = 0;
let isSuspended = false;
let idleWatcherInterval: number | undefined;

function startIdleWatcher(): void {
  if (idleWatcherInterval !== undefined) return;
  idleWatcherInterval = window.setInterval(() => {
    if (!booster || !currentEnabled) return;

    const anyPlaying = findMediaElements().some((el) => !el.paused && !el.ended);
    if (anyPlaying) {
      idleTicks = 0;
      if (isSuspended) {
        isSuspended = false;
        void booster.resume();
        startMeterReporting();
      }
      return;
    }

    idleTicks++;
    if (idleTicks >= IDLE_SUSPEND_TICKS && !isSuspended) {
      isSuspended = true;
      void booster.suspend();
      stopMeterReporting();
    }
  }, IDLE_CHECK_INTERVAL_MS);
}

let mutationDebounceTimer: number | undefined;

function scheduleAttachOnMutation(): void {
  if (!currentEnabled) return;
  if (mutationDebounceTimer !== undefined) return;
  mutationDebounceTimer = window.setTimeout(() => {
    mutationDebounceTimer = undefined;
    void getSiteSettings(tabOrigin).then((s) => attachAll(s));
  }, 250);
}


async function init(): Promise<void> {
  await resolveTabOrigin();

  const settings = await getSiteSettings(tabOrigin);
  currentEnabled = settings.enabled;

  if (currentEnabled) {
    await attachAll(settings);
    startMeterReporting();
    startIdleWatcher();
  }

  const observer = new MutationObserver(scheduleAttachOnMutation);
  observer.observe(document.documentElement, { childList: true, subtree: true });

  document.addEventListener(
    "play",
    (event) => {
      const el = event.target;
      if (!(el instanceof HTMLMediaElement) || !currentEnabled) return;
      void getSiteSettings(tabOrigin).then((s) => attachAll(s));
    },
    { capture: true },
  );

  window.addEventListener(
    "keydown",
    (event) => {
      const isUp =
        (event.code === "ArrowUp" || event.key === "ArrowUp" || event.key === "Up") &&
        event.altKey &&
        (event.shiftKey || !event.ctrlKey);
      const isDown =
        (event.code === "ArrowDown" || event.key === "ArrowDown" || event.key === "Down") &&
        event.altKey &&
        (event.shiftKey || !event.ctrlKey);

      if (!isUp && !isDown) return;

      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      void (async () => {
        const settings = await getSiteSettings(tabOrigin);
        const currentSlider = gainToSlider(settings.gain);
        const nextSlider = isUp
          ? Math.min(5, currentSlider + 0.25)
          : Math.max(0, currentSlider - 0.25);
        const nextGain = sliderToGain(nextSlider);

        booster?.setGain(nextGain);
        showOsd(nextGain, settings.enabled);

        const nextSettings = { ...settings, gain: nextGain };
        await setSiteSettings(tabOrigin, nextSettings);
      })();
    },
    { capture: true },
  );
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  switch (message.type) {
    case "SET_GAIN": {
      if (message.origin !== tabOrigin) return false;
      booster?.setGain(message.gain);
      return false;
    }
    case "SET_LIMITER": {
      if (message.origin !== tabOrigin) return false;
      booster?.setLimiterEnabled(message.limiterEnabled);
      return false;
    }
    case "SET_EQ": {
      if (message.origin !== tabOrigin) return false;
      booster?.setEq(message.eq);
      return false;
    }
    case "SET_NOISE_GATE": {
      if (message.origin !== tabOrigin) return false;
      void booster?.setNoiseGateEnabled(message.enabled, message.threshold);
      return false;
    }
    case "SET_MONO": {
      if (message.origin !== tabOrigin) return false;
      booster?.setMono(message.mono);
      return false;
    }
    case "SET_PAN": {
      if (message.origin !== tabOrigin) return false;
      booster?.setPan(message.pan);
      return false;
    }
    case "SET_NORMALIZATION": {
      if (message.origin !== tabOrigin) return false;
      void booster?.setNormalizationEnabled(message.enabled, message.targetLufs);
      return false;
    }
    case "APPLY_SETTINGS": {
      if (message.origin !== tabOrigin) return false;
      const s = message.settings;
      booster?.setGain(s.gain);
      booster?.setEq(s.eq);
      booster?.setLimiterEnabled(s.limiterEnabled);
      booster?.setMono(s.mono);
      booster?.setPan(s.pan);
      void booster?.setNoiseGateEnabled(s.noiseGateEnabled, s.noiseGateThreshold);
      void booster?.setNormalizationEnabled(s.normalizationEnabled, s.targetLufs);
      booster?.setMultibandCompressor(s.multibandCompressor);
      booster?.setDeEsser(s.deEsser);
      booster?.setNotchFilter(s.notchFilter);
      booster?.setSpatialAudio(s.spatialAudio);
      booster?.setBassSaturator(s.bassSaturator);
      return false;
    }
    case "SHOW_OSD": {
      showOsd(message.gain, message.enabled);
      return false;
    }
    case "SET_ENABLED": {
      if (message.origin !== tabOrigin) return false;
      currentEnabled = message.enabled;
      if (currentEnabled) {
        void getSiteSettings(tabOrigin).then((s) => {
          void attachAll(s);
          startMeterReporting();
          startIdleWatcher();
        });
      } else {
        booster?.setGain(1);
        stopMeterReporting();
      }
      return false;
    }
    case "DEEP_CAPTURE_STATE": {
      if (message.origin !== tabOrigin) return false;
      usingDeepCapture = message.active;
      if (message.active) {
        // Offscreen document is now the source of truth for both audio processing and
        // metering on this tab — don't fight it with our own (unattached) readings.
        stopMeterReporting();
      } else if (currentEnabled) {
        startMeterReporting();
      }
      return false;
    }
    case "GET_STATE": {
      if (message.origin !== tabOrigin) return false;
      void getSiteSettings(tabOrigin).then((settings) => {
        sendResponse({
          type: "STATE_RESPONSE",
          origin: tabOrigin,
          settings,
          meterSupported: !usingDeepCapture,
          usingDeepCapture,
        } satisfies ExtensionMessage);
      });
      return true;
    }
    default:
      return false;
  }
});

void init();