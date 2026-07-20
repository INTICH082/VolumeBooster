import { AudioBooster } from "../lib/audio-booster";
import type { SiteSettings } from "../lib/types";

interface StartCaptureMessage {
  type: "START_OFFSCREEN_CAPTURE";
  streamId: string;
  tabId: number;
  settings: SiteSettings;
}
interface StopCaptureMessage {
  type: "STOP_OFFSCREEN_CAPTURE";
  tabId: number;
}
type OffscreenMessage = StartCaptureMessage | StopCaptureMessage;

const activeCaptures = new Map<number, { stream: MediaStream; booster: AudioBooster; audioEl: HTMLAudioElement }>();

async function startCapture(msg: StartCaptureMessage): Promise<void> {
  stopCapture(msg.tabId);

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      mandatory: {
        chromeMediaSource: "tab",
        chromeMediaSourceId: msg.streamId,
      },
    } as MediaTrackConstraints,
    video: false,
  });

  const settings = msg.settings;
  const booster = new AudioBooster(settings.gain, settings.limiterEnabled, settings.eq);
  await booster.resume();
  booster.setPan(settings.pan);
  booster.setMono(settings.mono);
  if (settings.noiseGateEnabled) {
    await booster.setNoiseGateEnabled(true, settings.noiseGateThreshold);
  }

  const audioEl = new Audio();
  audioEl.srcObject = stream;
  audioEl.muted = false;
  await audioEl.play();
  booster.attach(audioEl);

  activeCaptures.set(msg.tabId, { stream, booster, audioEl });
}

function stopCapture(tabId: number): void {
  const existing = activeCaptures.get(tabId);
  if (!existing) return;
  existing.audioEl.pause();
  existing.stream.getTracks().forEach((track) => track.stop());
  existing.booster.destroy();
  activeCaptures.delete(tabId);
}

chrome.runtime.onMessage.addListener((message: OffscreenMessage) => {
  if (message.type === "START_OFFSCREEN_CAPTURE") {
    void startCapture(message);
  } else if (message.type === "STOP_OFFSCREEN_CAPTURE") {
    stopCapture(message.tabId);
  }
});