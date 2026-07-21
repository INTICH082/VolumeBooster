import { AudioBooster } from "../lib/audio-booster";
import { getSiteSettings } from "../lib/storage";
import { originFromUrl, type ExtensionMessage, type SiteSettings } from "../lib/types";

const origin = originFromUrl(location.href);

let booster: AudioBooster | null = null;
let meterInterval: number | undefined;
let currentEnabled = true;
let hintSent = false;
let usingDeepCapture = false;

function findMediaElements(): HTMLMediaElement[] {
  return Array.from(document.querySelectorAll("audio, video"));
}

function ensureBooster(settings: SiteSettings): AudioBooster {
  if (!booster) {
    booster = new AudioBooster(settings.gain, settings.limiterEnabled, settings.eq);
    booster.setPan(settings.pan);
    booster.setMono(settings.mono);
    if (settings.noiseGateEnabled) {
      void booster.setNoiseGateEnabled(true, settings.noiseGateThreshold);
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
    chrome.runtime.sendMessage<ExtensionMessage>({
      type: "CONTENT_ATTACHED",
      origin,
      elementCount: attachedCount,
    }).catch(() => {});
  }

  const cannotAttachAnything = attachFailures > 0 && attachedCount === 0 && elements.length > 0;
  if (cannotAttachAnything && !hintSent) {
    hintSent = true;
    usingDeepCapture = true;
    chrome.runtime.sendMessage({ type: "REQUEST_TAB_CAPTURE_HINT", origin }).catch(() => {});
  }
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
  if (meterInterval !== undefined) return;
  meterInterval = window.setInterval(() => {
    if (!booster || !currentEnabled) return;
    const reading = booster.readMeter();
    chrome.runtime.sendMessage<ExtensionMessage>({
      type: "METER_UPDATE",
      origin,
      peak: reading.peak,
      rms: reading.rms,
      clipping: reading.clipping,
    }).catch(() => {});
  }, 200);
}

function stopMeterReporting(): void {
  if (meterInterval !== undefined) {
    window.clearInterval(meterInterval);
    meterInterval = undefined;
  }
}

let mutationDebounceTimer: number | undefined;

function scheduleAttachOnMutation(): void {
  if (!currentEnabled) return;
  if (mutationDebounceTimer !== undefined) return;
  mutationDebounceTimer = window.setTimeout(() => {
    mutationDebounceTimer = undefined;
    void getSiteSettings(origin).then((s) => attachAll(s));
  }, 400);
}

async function init(): Promise<void> {
  const settings = await getSiteSettings(origin);
  currentEnabled = settings.enabled;

  if (currentEnabled) {
    await attachAll(settings);
    startMeterReporting();
  }

  const observer = new MutationObserver(scheduleAttachOnMutation);
  observer.observe(document.documentElement, { childList: true, subtree: true });

  document.addEventListener(
    "play",
    (event) => {
      const el = event.target;
      if ((el instanceof HTMLMediaElement) && currentEnabled && booster) {
        booster.attach(el);
      }
    },
    { capture: true },
  );
}

chrome.runtime.onMessage.addListener((message: ExtensionMessage, _sender, sendResponse) => {
  switch (message.type) {
    case "SET_GAIN": {
      if (message.origin !== origin) return false;
      booster?.setGain(message.gain);
      return false;
    }
    case "SET_LIMITER": {
      if (message.origin !== origin) return false;
      booster?.setLimiterEnabled(message.limiterEnabled);
      return false;
    }
    case "SET_EQ": {
      if (message.origin !== origin) return false;
      booster?.setEq(message.eq);
      return false;
    }
    case "SET_NOISE_GATE": {
      if (message.origin !== origin) return false;
      void booster?.setNoiseGateEnabled(message.enabled, message.threshold);
      return false;
    }
    case "SET_MONO": {
      if (message.origin !== origin) return false;
      booster?.setMono(message.mono);
      return false;
    }
    case "SET_PAN": {
      if (message.origin !== origin) return false;
      booster?.setPan(message.pan);
      return false;
    }
    case "APPLY_SETTINGS": {
      if (message.origin !== origin) return false;
      const s = message.settings;
      booster?.setGain(s.gain);
      booster?.setEq(s.eq);
      booster?.setLimiterEnabled(s.limiterEnabled);
      booster?.setMono(s.mono);
      booster?.setPan(s.pan);
      void booster?.setNoiseGateEnabled(s.noiseGateEnabled, s.noiseGateThreshold);
      return false;
    }
    case "SET_ENABLED": {
      if (message.origin !== origin) return false;
      currentEnabled = message.enabled;
      if (currentEnabled) {
        void getSiteSettings(origin).then((s) => {
          void attachAll(s);
          startMeterReporting();
        });
      } else {
        booster?.setGain(1);
        stopMeterReporting();
      }
      return false;
    }
    case "GET_STATE": {
      if (message.origin !== origin) return false;
      void getSiteSettings(origin).then((settings) => {
        sendResponse({
          type: "STATE_RESPONSE",
          origin,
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