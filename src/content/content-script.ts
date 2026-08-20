import { AudioBooster } from "../lib/audio-booster";
import { getSiteSettings } from "../lib/storage";
import { originFromUrl, type ExtensionMessage, type SiteSettings } from "../lib/types";

let tabOrigin = originFromUrl(location.href);

let booster: AudioBooster | null = null;
let meterInterval: number | undefined;
let currentEnabled = true;
let hintSent = false;
let usingDeepCapture = false;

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