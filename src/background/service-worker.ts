import { originFromUrl, type ExtensionMessage } from "../lib/types";
import { getGlobalSettings, getSiteSettings } from "../lib/storage";

const OFFSCREEN_PATH = "offscreen/offscreen.html";
let offscreenReady: Promise<void> | null = null;

const tabsNeedingCapture = new Set<number>();
const captureInFlight = new Set<number>();

async function startTabCaptureFallback(tabId: number, origin: string): Promise<void> {
  if (captureInFlight.has(tabId)) return;
  captureInFlight.add(tabId);

  try {
    const globalSettings = await getGlobalSettings();
    if (!globalSettings.useTabCaptureFallback) return;

    const siteSettings = await getSiteSettings(origin);
    if (!siteSettings.enabled) return;

    await ensureOffscreenDocument();

    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
        if (chrome.runtime.lastError || !id) {
          reject(chrome.runtime.lastError ?? new Error("Идентификатор потока не получен"));
          return;
        }
        resolve(id);
      });
    });

    await chrome.runtime.sendMessage({
      type: "START_OFFSCREEN_CAPTURE",
      streamId,
      tabId,
      gain: siteSettings.gain,
      limiterEnabled: siteSettings.limiterEnabled,
    });

    tabsNeedingCapture.add(tabId);
  } catch (err) {
    console.warn("[VolumeBooster] Резервный захват вкладки не удался:", err);
  } finally {
    captureInFlight.delete(tabId);
  }
}

async function ensureOffscreenDocument(): Promise<void> {
  if (offscreenReady) return offscreenReady;

  offscreenReady = (async () => {
    const existing = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    if (existing.length > 0) return;

    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: [chrome.offscreen.Reason.USER_MEDIA],
      justification:
        "Усиливает громкость звука вкладки выше 100% для медиа, которое нельзя обработать напрямую через Web Audio (кросс-доменные iframe).",
    });
  })();

  return offscreenReady;
}

async function updateBadge(tabId: number, gain: number, enabled: boolean): Promise<void> {
  if (!enabled || gain <= 1.01) {
    await chrome.action.setBadgeText({ tabId, text: "" });
    return;
  }
  const percent = Math.round(gain * 100);
  await chrome.action.setBadgeText({ tabId, text: `${percent}` });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#C97A3D" });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.create({
    id: "reset-gain",
    title: "Volume Booster: сбросить эту вкладку на 100%",
    contexts: ["action"],
  });
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "reset-gain" || !tab?.id || !tab.url) return;
  const origin = originFromUrl(tab.url);
  await chrome.tabs.sendMessage(tab.id, { type: "SET_GAIN", origin, gain: 1 } satisfies ExtensionMessage);
});

chrome.commands.onCommand.addListener(async (command) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url) return;
  const origin = originFromUrl(tab.url);
  const settings = await getSiteSettings(origin);

  let nextGain = settings.gain;
  if (command === "increase-gain") nextGain = Math.min(5, settings.gain + 0.25);
  if (command === "decrease-gain") nextGain = Math.max(0, settings.gain - 0.25);

  await chrome.tabs.sendMessage(tab.id, { type: "SET_GAIN", origin, gain: nextGain } satisfies ExtensionMessage);
  await updateBadge(tab.id, nextGain, settings.enabled);
});

chrome.runtime.onMessage.addListener((message: ExtensionMessage & { type: string }, sender, sendResponse) => {
  (async () => {
    switch (message.type) {
      case "CONTENT_ATTACHED": {
        if (sender.tab?.id !== undefined) {
          const settings = await getSiteSettings(message.origin);
          await updateBadge(sender.tab.id, settings.gain, settings.enabled);
        }
        break;
      }
      case "REQUEST_TAB_CAPTURE_HINT": {
        if (sender.tab?.id !== undefined) {
          await startTabCaptureFallback(sender.tab.id, message.origin);
        }
        break;
      }
      case "REQUEST_TAB_CAPTURE": {
        await startTabCaptureFallback(message.tabId, message.origin);
        break;
      }
      case "STOP_TAB_CAPTURE": {
        chrome.runtime.sendMessage({ type: "STOP_OFFSCREEN_CAPTURE", tabId: message.tabId });
        tabsNeedingCapture.delete(message.tabId);
        break;
      }
      default:
        break;
    }
    sendResponse({ ok: true });
  })();
  return true;
});

export {};