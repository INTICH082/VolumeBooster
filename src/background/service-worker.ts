import { MAX_DISPLAY_PERCENT, gainToSlider, originFromUrl, sliderToGain, type ExtensionMessage, type SiteSettings } from "../lib/types";
import { getGlobalSettings, getSiteSettings, setSiteSettings } from "../lib/storage";
import { logDiagnostic, describeError } from "../lib/diagnostics";

const OFFSCREEN_PATH = "offscreen/offscreen.html";
const CAPTURES_KEY = "activeCaptures";
let offscreenReady: Promise<void> | null = null;

const hasTabCaptureSupport = typeof chrome.tabCapture?.getMediaStreamId === "function";
const hasOffscreenSupport =
  typeof chrome.offscreen?.createDocument === "function" &&
  typeof chrome.runtime?.getContexts === "function";
const hasDeepCaptureSupport = hasTabCaptureSupport && hasOffscreenSupport;

const captureInFlight = new Set<number>();

async function getActiveCaptures(): Promise<Record<number, string>> {
  if (!chrome.storage.session) return {};
  const result = await chrome.storage.session.get(CAPTURES_KEY);
  return (result[CAPTURES_KEY] as Record<number, string> | undefined) ?? {};
}

async function isCaptureActive(tabId: number): Promise<boolean> {
  const captures = await getActiveCaptures();
  return tabId in captures;
}

async function markCaptureActive(tabId: number, origin: string): Promise<void> {
  if (!chrome.storage.session) return;
  const captures = await getActiveCaptures();
  captures[tabId] = origin;
  await chrome.storage.session.set({ [CAPTURES_KEY]: captures });
}

async function markCaptureInactive(tabId: number): Promise<void> {
  if (!chrome.storage.session) return;
  const captures = await getActiveCaptures();
  if (!(tabId in captures)) return;
  delete captures[tabId];
  await chrome.storage.session.set({ [CAPTURES_KEY]: captures });
}

async function startCaptureWithStreamId(tabId: number, origin: string, streamId: string): Promise<void> {
  if (!hasDeepCaptureSupport) {
    throw new Error("Deep tab capture is not supported in this browser");
  }
  const siteSettings = await getSiteSettings(origin);
  await ensureOffscreenDocument();

  const response = (await chrome.runtime.sendMessage({
    type: "START_OFFSCREEN_CAPTURE",
    streamId,
    tabId,
    origin,
    settings: siteSettings,
  })) as { ok: boolean; error?: string } | undefined;

  if (!response?.ok) {
    await logDiagnostic("background", "error", `Offscreen capture failed for ${origin}: ${response?.error ?? "no response"}`);
    throw new Error(response?.error ?? "offscreen document did not respond");
  }

  await logDiagnostic("background", "info", `Deep capture started for ${origin} (tab ${tabId})`);
  await markCaptureActive(tabId, origin);

  // The offscreen document now owns real audio processing (and meter readings) for this
  // tab, so tell the content script to stop reporting its own (silent/orphaned) meter data.
  chrome.tabs.sendMessage(tabId, { type: "DEEP_CAPTURE_STATE", origin, active: true } satisfies ExtensionMessage).catch(() => {});

  try {
    const tabInfo = await chrome.tabs.get(tabId);
    const muted = tabInfo.mutedInfo?.muted ?? false;
    const reason = tabInfo.mutedInfo?.reason ?? "none";
    await logDiagnostic(
      "background",
      muted && reason === "capture" ? "info" : "warn",
      `Post-capture tab state for ${origin}: audible=${tabInfo.audible}, muted=${muted}, muteReason=${reason}` +
        (!muted || reason !== "capture"
          ? " — tab is NOT marked as muted-by-capture, original audio may still be playing unprocessed"
          : " — original output correctly silenced, only our processed copy should be audible"),
    );
  } catch (err) {
    await logDiagnostic("background", "warn", `Could not read post-capture tab state for ${origin}: ${describeError(err)}`);
  }

  setTimeout(() => {
    void (async () => {
      if (!(await isCaptureActive(tabId))) return;
      try {
        const tabInfo = await chrome.tabs.get(tabId);
        const muted = tabInfo.mutedInfo?.muted ?? false;
        const reason = tabInfo.mutedInfo?.reason ?? "none";
        await logDiagnostic(
          "background",
          muted && reason === "capture" ? "info" : "warn",
          `Tab state 2s after capture start for ${origin}: audible=${tabInfo.audible}, muted=${muted}, muteReason=${reason}`,
        );
      } catch {}
    })();
  }, 2000);
}

async function startTabCaptureFallback(tabId: number, origin: string): Promise<void> {
  if (!hasDeepCaptureSupport) return;
  if (captureInFlight.has(tabId) || (await isCaptureActive(tabId))) return;
  captureInFlight.add(tabId);

  try {
    const globalSettings = await getGlobalSettings();
    if (!globalSettings.useTabCaptureFallback) return;

    const siteSettings = await getSiteSettings(origin);
    if (!siteSettings.enabled) return;

    const streamId = await new Promise<string>((resolve, reject) => {
      chrome.tabCapture.getMediaStreamId({ targetTabId: tabId }, (id) => {
        if (chrome.runtime.lastError || !id) {
          reject(chrome.runtime.lastError ?? new Error("No stream id returned"));
          return;
        }
        resolve(id);
      });
    });

    await startCaptureWithStreamId(tabId, origin, streamId);
  } catch (err) {
    console.warn("[SoundEnhancer] Tab capture fallback failed:", err);
    await logDiagnostic("background", "error", `Automatic tab capture failed for ${origin}: ${describeError(err)}`);
  } finally {
    captureInFlight.delete(tabId);
  }
}

async function stopTabCaptureFallback(tabId: number): Promise<void> {
  const captures = await getActiveCaptures();
  const origin = captures[tabId];
  if (!origin) return;

  await markCaptureInactive(tabId);
  chrome.runtime.sendMessage({ type: "STOP_OFFSCREEN_CAPTURE", tabId }).catch(() => {});
  chrome.tabs.sendMessage(tabId, { type: "DEEP_CAPTURE_STATE", origin, active: false } satisfies ExtensionMessage).catch(() => {});
}

async function ensureOffscreenDocument(): Promise<void> {
  if (!hasOffscreenSupport) {
    throw new Error("Offscreen documents are not supported in this browser");
  }
  if (offscreenReady) return offscreenReady;

  offscreenReady = (async () => {
    const existing = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    if (existing.length > 0) return;

    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: [chrome.offscreen.Reason.USER_MEDIA],
      justification: chrome.i18n.getMessage("offscreenJustification"),
    });
  })().finally(() => {
    offscreenReady = null;
  });

  return offscreenReady;
}

async function updateBadge(tabId: number, gain: number, enabled: boolean): Promise<void> {
  if (!enabled || gain <= 1.01) {
    await chrome.action.setBadgeText({ tabId, text: "" });
    return;
  }
  const percent = Math.round(gainToSlider(gain) * 100);
  await chrome.action.setBadgeText({ tabId, text: `${percent}` });
  await chrome.action.setBadgeBackgroundColor({ tabId, color: "#C97A3D" });
}

async function applySettingsToTab(tabId: number, origin: string, settings: SiteSettings): Promise<void> {
  await chrome.tabs.sendMessage(tabId, { type: "APPLY_SETTINGS", origin, settings } satisfies ExtensionMessage).catch(() => {});
  if (await isCaptureActive(tabId)) {
    chrome.runtime.sendMessage({ type: "UPDATE_CAPTURE_SETTINGS", tabId, settings }).catch(() => {});
  }
  await updateBadge(tabId, settings.gain, settings.enabled);
}


async function activateCaptureFromUserGesture(tab: chrome.tabs.Tab): Promise<void> {
  if (!hasDeepCaptureSupport || !tab.id || !tab.url) return;
  const origin = originFromUrl(tab.url);
  try {
    await startTabCaptureFallback(tab.id, origin);
  } catch (err) {
    await logDiagnostic("background", "error", `Manual tab capture activation failed: ${describeError(err)}`);
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create(
      {
        id: "reset-gain",
        title: chrome.i18n.getMessage("contextMenuReset"),
        contexts: ["action"],
      },
      () => {
        void chrome.runtime.lastError;
      },
    );
  });
});

async function maybeRecoverDeepCapture(tabId: number, origin: string): Promise<void> {
  if (!hasDeepCaptureSupport || (await isCaptureActive(tabId))) return;
  try {
    const response = (await chrome.tabs.sendMessage(tabId, {
      type: "GET_STATE",
      origin,
    } satisfies ExtensionMessage)) as ExtensionMessage | undefined;
    if (response?.type === "STATE_RESPONSE" && response.usingDeepCapture) {
      await startTabCaptureFallback(tabId, origin);
    }
  } catch {}
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "reset-gain" || !tab?.id || !tab.url) return;
  const origin = originFromUrl(tab.url);
  const settings = await getSiteSettings(origin);
  await applySettingsToTab(tab.id, origin, { ...settings, gain: 1 });
  await maybeRecoverDeepCapture(tab.id, origin);
});

chrome.commands.onCommand.addListener(async (command) => {
  let [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) {
    const fallback = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    tab = fallback[0];
  }
  if (!tab) return;

  if (command === "capture-tab-audio") {
    await activateCaptureFromUserGesture(tab);
    return;
  }

  if (command !== "increase-gain" && command !== "decrease-gain") return;
  if (!tab.id) return;
  const url = tab.url || (await chrome.tabs.get(tab.id).catch(() => null))?.url;
  if (!url || !/^https?:/.test(url)) return;
  const origin = originFromUrl(url);
  const settings = await getSiteSettings(origin);

  // Steps happen in slider/percent space (25% per press) so the keyboard shortcuts feel
  // consistent with dragging the popup's boost slider, then get converted through the same
  // curve the slider uses so a given step always means the same perceptual jump in loudness.
  const currentSlider = gainToSlider(settings.gain);
  const nextSlider =
    command === "increase-gain"
      ? Math.min(MAX_DISPLAY_PERCENT / 100, currentSlider + 0.25)
      : Math.max(0, currentSlider - 0.25);
  const nextGain = sliderToGain(nextSlider);

  const nextSettings = { ...settings, gain: nextGain };
  await setSiteSettings(origin, nextSettings);
  await applySettingsToTab(tab.id, origin, nextSettings);
  await maybeRecoverDeepCapture(tab.id, origin);

  chrome.tabs
    .sendMessage(
      tab.id,
      {
        type: "SHOW_OSD",
        gain: nextGain,
        enabled: settings.enabled,
      } satisfies ExtensionMessage,
      { frameId: 0 },
    )
    .catch(() => {});
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void stopTabCaptureFallback(tabId);
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
  if (changeInfo.status !== "loading" || !changeInfo.url) return;
  void (async () => {
    const captures = await getActiveCaptures();
    const capturedOrigin = captures[tabId];
    if (capturedOrigin && originFromUrl(changeInfo.url as string) !== capturedOrigin) {
      await stopTabCaptureFallback(tabId);
    }
  })();
});

const HANDLED_RUNTIME_MESSAGES = new Set([
  "CONTENT_ATTACHED",
  "REQUEST_TAB_CAPTURE_HINT",
  "REQUEST_TAB_CAPTURE",
  "START_CAPTURE_WITH_STREAM_ID",
  "STOP_TAB_CAPTURE",
  "APPLY_SETTINGS_TO_TAB",
  "GET_TAB_ORIGIN",
  "IS_CAPTURE_ACTIVE",
]);

chrome.runtime.onMessage.addListener((message: ExtensionMessage & { type: string }, sender, sendResponse) => {
  if (!message || !HANDLED_RUNTIME_MESSAGES.has(message.type)) {
    return false;
  }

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
          if (!hasDeepCaptureSupport) {
            await logDiagnostic(
              "content-script",
              "warn",
              `Normal Web Audio attach failed for ${message.origin} (deep tab capture is not supported in this browser)`,
            );
            break;
          }
          await logDiagnostic("content-script", "warn", `Normal Web Audio attach failed for ${message.origin}, requesting deep capture`);
          await startTabCaptureFallback(sender.tab.id, message.origin);
        }
        break;
      }
      case "REQUEST_TAB_CAPTURE": {
        await startTabCaptureFallback(message.tabId, message.origin);
        break;
      }
      case "START_CAPTURE_WITH_STREAM_ID": {
        try {
          await startCaptureWithStreamId(message.tabId, message.origin, message.streamId);
          sendResponse({ type: "START_CAPTURE_RESULT", ok: true } satisfies ExtensionMessage);
        } catch (err) {
          await logDiagnostic("popup", "error", `Manual deep capture failed for ${message.origin}: ${describeError(err)}`);
          sendResponse({ type: "START_CAPTURE_RESULT", ok: false, error: describeError(err) } satisfies ExtensionMessage);
        }
        return;
      }
      case "STOP_TAB_CAPTURE": {
        await stopTabCaptureFallback(message.tabId);
        break;
      }
      case "APPLY_SETTINGS_TO_TAB": {
        await applySettingsToTab(message.tabId, message.origin, message.settings);
        // If this tab relies on tab-capture (VK/Spotify/Yandex Music-style DRM/CORS-blocked
        // sites) and the offscreen document was evicted by Chrome in the meantime, re-create
        // it now so metering/processing don't silently go dead after a settings change.
        await maybeRecoverDeepCapture(message.tabId, message.origin);
        break;
      }
      case "GET_TAB_ORIGIN": {
        const tabUrl = sender.tab?.url ?? sender.url ?? "";
        sendResponse({ type: "TAB_ORIGIN_RESPONSE", origin: originFromUrl(tabUrl) } satisfies ExtensionMessage);
        return;
      }
      case "IS_CAPTURE_ACTIVE": {
        const active = await isCaptureActive(message.tabId);
        sendResponse({ type: "CAPTURE_ACTIVE_RESPONSE", active } satisfies ExtensionMessage);
        return;
      }
      default:
        break;
    }
    sendResponse({ ok: true });
  })();
  return true;
});

export {};