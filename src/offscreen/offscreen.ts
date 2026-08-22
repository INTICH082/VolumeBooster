import { AudioBooster } from "../lib/audio-booster";
import type { SiteSettings } from "../lib/types";
import { logDiagnostic, describeError } from "../lib/diagnostics";

interface StartCaptureMessage {
  type: "START_OFFSCREEN_CAPTURE";
  streamId: string;
  tabId: number;
  origin: string;
  settings: SiteSettings;
}
interface StopCaptureMessage {
  type: "STOP_OFFSCREEN_CAPTURE";
  tabId: number;
}
interface UpdateCaptureSettingsMessage {
  type: "UPDATE_CAPTURE_SETTINGS";
  tabId: number;
  settings: SiteSettings;
}
type OffscreenMessage = StartCaptureMessage | StopCaptureMessage | UpdateCaptureSettingsMessage;

const METER_REPORT_INTERVAL_MS = 200;

interface ActiveCapture {
  stream: MediaStream;
  booster: AudioBooster;
  source: MediaStreamAudioSourceNode | null;
  audioEl: HTMLAudioElement | null;
  origin: string;
  meterIntervalId: number;
}

const activeCaptures = new Map<number, ActiveCapture>();

function startMeterReporting(origin: string, booster: AudioBooster): number {
  return window.setInterval(() => {
    const reading = booster.readMeter();
    chrome.runtime
      .sendMessage({
        type: "METER_UPDATE",
        origin,
        peak: reading.peak,
        rms: reading.rms,
        clipping: reading.clipping,
        lufs: booster.getCurrentLufs(),
        spectrum: booster.readSpectrum(),
      })
      .catch(() => {});
  }, METER_REPORT_INTERVAL_MS);
}

function applySettings(booster: AudioBooster, settings: SiteSettings): void {
  booster.setGain(settings.gain);
  booster.setEq(settings.eq);
  booster.setLimiterEnabled(settings.limiterEnabled);
  booster.setMono(settings.mono);
  booster.setPan(settings.pan);
  void booster.setNoiseGateEnabled(settings.noiseGateEnabled, settings.noiseGateThreshold);
  void booster.setNormalizationEnabled(settings.normalizationEnabled, settings.targetLufs);
  booster.setMultibandCompressor(settings.multibandCompressor);
  booster.setDeEsser(settings.deEsser);
  booster.setNotchFilter(settings.notchFilter);
  booster.setSpatialAudio(settings.spatialAudio);
  booster.setBassSaturator(settings.bassSaturator);
}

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

  const audioTracks = stream.getAudioTracks();
  const tabTrack = audioTracks[0];
  await logDiagnostic(
    "offscreen",
    "info",
    `capture-track state: tracks=${audioTracks.length}; enabled=${tabTrack?.enabled ?? false}; muted=${tabTrack?.muted ?? true}; readyState=${tabTrack?.readyState ?? "none"}; label=${tabTrack?.label ?? "none"}`
  );

  tabTrack?.addEventListener("mute", () => {
    void logDiagnostic("offscreen", "warn", "captured audio track emitted mute event");
  });
  tabTrack?.addEventListener("unmute", () => {
    void logDiagnostic("offscreen", "info", "captured audio track emitted unmute event");
  });
  tabTrack?.addEventListener("ended", () => {
    void logDiagnostic("offscreen", "error", "captured audio track ended");
  });

  await logDiagnostic(
    "offscreen",
    audioTracks.length > 0 ? "info" : "error",
    `getUserMedia returned ${audioTracks.length} audio track(s) for tab ${msg.tabId}` +
      (audioTracks.length > 0
        ? `; track[0] enabled=${audioTracks[0]?.enabled} muted=${audioTracks[0]?.muted} readyState=${audioTracks[0]?.readyState}`
        : ""),
  );

  const booster = new AudioBooster(
    msg.settings.gain,
    msg.settings.limiterEnabled,
    msg.settings.eq,
    msg.settings.multibandCompressor,
    msg.settings.deEsser,
    msg.settings.notchFilter,
    msg.settings.spatialAudio,
    msg.settings.bassSaturator,
  );
  await booster.resume();
  applySettings(booster, msg.settings);

  let source: MediaStreamAudioSourceNode | null = null;
  let audioEl: HTMLAudioElement | null = null;

  try {
    source = booster.getContext().createMediaStreamSource(stream);
    source.connect(booster.getInputNode());
    await logDiagnostic(
      "offscreen",
      "info",
      `Direct MediaStreamAudioSourceNode attached for tab ${msg.tabId}`,
    );
  } catch (err) {
    await logDiagnostic(
      "offscreen",
      "warn",
      `Direct stream attachment failed, using HTMLAudio fallback for tab ${msg.tabId}: ${describeError(err)}`,
    );
    audioEl = new Audio();
    audioEl.srcObject = stream;
    await audioEl.play();
    booster.attach(audioEl);
  }

  const meterIntervalId = startMeterReporting(msg.origin, booster);
  activeCaptures.set(msg.tabId, { stream, booster, source, audioEl, origin: msg.origin, meterIntervalId });

  window.setTimeout(() => {
    if (!activeCaptures.has(msg.tabId)) return;
    const reading = booster.readMeter();
    void logDiagnostic(
      "offscreen",
      reading.rms > 0.0005 ? "info" : "warn",
      `Signal check 2s after capture start for tab ${msg.tabId}: rms=${reading.rms.toFixed(6)} peak=${reading.peak.toFixed(6)}` +
        (reading.rms <= 0.0005 ? " — stream connected but no audio data detected in the graph" : " — audio flowing normally"),
    );
  }, 2000);
}

function stopCapture(tabId: number): void {
  const existing = activeCaptures.get(tabId);
  if (!existing) return;
  window.clearInterval(existing.meterIntervalId);
  existing.source?.disconnect();
  existing.audioEl?.pause();
  existing.stream.getTracks().forEach((track) => track.stop());
  existing.booster.destroy();
  activeCaptures.delete(tabId);
}

chrome.runtime.onMessage.addListener((message: OffscreenMessage, _sender, sendResponse) => {
  if (message.type === "START_OFFSCREEN_CAPTURE") {
    startCapture(message)
      .then(() => sendResponse({ ok: true }))
      .catch((err: unknown) => {
        const errText = describeError(err);
        console.warn("[SoundEnhancer] Offscreen capture failed:", err);
        sendResponse({ ok: false, error: errText });
      });
    return true;
  } else if (message.type === "STOP_OFFSCREEN_CAPTURE") {
    stopCapture(message.tabId);
  } else if (message.type === "UPDATE_CAPTURE_SETTINGS") {
    const existing = activeCaptures.get(message.tabId);
    if (existing) applySettings(existing.booster, message.settings);
  }
  return false;
});