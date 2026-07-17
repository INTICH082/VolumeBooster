import { AudioBooster } from "../lib/audio-booster";
import { getSiteSettings } from "../lib/storage";
import { originFromUrl, type ExtensionMessage } from "../lib/types";

const origin = originFromUrl(location.href);

let booster: AudioBooster | null = null;
let meterInterval: number | undefined;
let currentEnabled = true;
let attachFailures = 0;

function findMediaElements(): HTMLMediaElement[] {
  return Array.from(document.querySelectorAll("audio, video"));
}

function ensureBooster(gain: number, limiterEnabled: boolean): AudioBooster {
  if (!booster) {
    booster = new AudioBooster(gain, limiterEnabled);
  }
  return booster;
}

async function attachAll(gain: number, limiterEnabled: boolean): Promise<void> {
  const elements = findMediaElements();
  if (elements.length === 0 && !booster) return;

  const instance = ensureBooster(gain, limiterEnabled);
  await instance.resume();
  armGestureResume(instance);

  let attachedCount = 0;
  for (const el of elements) {
    const ok = instance.attach(el);
    if (ok) attachedCount++;
    else attachFailures++;
  }

  if (attachedCount > 0) {
    chrome.runtime.sendMessage<ExtensionMessage>({
      type: "CONTENT_ATTACHED",
      origin,
      elementCount: attachedCount,
    }).catch(() => {});
  }

  if (attachFailures > 0 && attachedCount === 0 && elements.length > 0) {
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

async function init(): Promise<void> {
  const settings = await getSiteSettings(origin);
  currentEnabled = settings.enabled;

  if (currentEnabled) {
    await attachAll(settings.gain, settings.limiterEnabled);
    startMeterReporting();
  }

  const observer = new MutationObserver(() => {
    if (!currentEnabled) return;
    void attachAll(booster?.getGain() ?? settings.gain, settings.limiterEnabled);
  });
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
    case "SET_ENABLED": {
      if (message.origin !== origin) return false;
      currentEnabled = message.enabled;
      if (currentEnabled) {
        void getSiteSettings(origin).then((s) => {
          void attachAll(s.gain, s.limiterEnabled);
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
          meterSupported: true,
        } satisfies ExtensionMessage);
      });
      return true;
    }
    default:
      return false;
  }
});

void init();