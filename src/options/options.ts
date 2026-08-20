import {
  getAllSiteSettings,
  getGlobalSettings,
  removeSiteSettings,
  setGlobalSettings,
} from "../lib/storage";
import { gainToDb, type SiteSettings } from "../lib/types";
import { clearDiagnostics, formatDiagnosticsAsText, getDiagnostics, type DiagnosticEntry } from "../lib/diagnostics";

function applyI18n(): void {
  document.documentElement.lang = chrome.i18n.getUILanguage().split("-")[0] ?? "en";
  document.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => {
    const key = el.dataset.i18n;
    if (key) el.textContent = chrome.i18n.getMessage(key);
  });
}

applyI18n();

const els = {
  defaultGain: document.getElementById("default-gain") as HTMLInputElement,
  defaultGainValue: document.getElementById("default-gain-value") as HTMLOutputElement,
  defaultLimiter: document.getElementById("default-limiter") as HTMLInputElement,
  tabCaptureFallback: document.getElementById("tabcapture-fallback") as HTMLInputElement,
  defaultBass: document.getElementById("default-bass") as HTMLInputElement,
  defaultBassValue: document.getElementById("default-bass-value") as HTMLOutputElement,
  defaultMid: document.getElementById("default-mid") as HTMLInputElement,
  defaultMidValue: document.getElementById("default-mid-value") as HTMLOutputElement,
  defaultTreble: document.getElementById("default-treble") as HTMLInputElement,
  defaultTrebleValue: document.getElementById("default-treble-value") as HTMLOutputElement,
  defaultNormalization: document.getElementById("default-normalization") as HTMLInputElement,
  defaultTargetLufs: document.getElementById("default-target-lufs") as HTMLInputElement,
  defaultTargetLufsValue: document.getElementById("default-target-lufs-value") as HTMLOutputElement,
  sitesBody: document.getElementById("sites-body") as HTMLTableSectionElement,
  emptyState: document.getElementById("empty-state") as HTMLElement,
  resetAllBtn: document.getElementById("reset-all-btn") as HTMLButtonElement,
  incognitoStatus: document.getElementById("incognito-status") as HTMLElement,
  saveIndicator: document.getElementById("save-indicator") as HTMLElement,
  capturesList: document.getElementById("captures-list") as HTMLElement,
  capturesEmpty: document.getElementById("captures-empty") as HTMLElement,
  diagnosticsList: document.getElementById("diagnostics-list") as HTMLElement,
  diagnosticsEmpty: document.getElementById("diagnostics-empty") as HTMLElement,
  copyDiagnosticsBtn: document.getElementById("copy-diagnostics-btn") as HTMLButtonElement,
  clearDiagnosticsBtn: document.getElementById("clear-diagnostics-btn") as HTMLButtonElement,
};

let saveIndicatorTimeout: number | undefined;

function flashSaved(): void {
  els.saveIndicator.textContent = chrome.i18n.getMessage("optionsSaved");
  els.saveIndicator.classList.add("is-visible");
  window.clearTimeout(saveIndicatorTimeout);
  saveIndicatorTimeout = window.setTimeout(() => {
    els.saveIndicator.classList.remove("is-visible");
  }, 1200);
}

function describeEffects(settings: SiteSettings): string {
  const parts: string[] = [];
  const eq = settings.eq;
  if (eq.subBass !== 0 || eq.bass !== 0 || eq.mid !== 0 || eq.presence !== 0 || eq.treble !== 0) {
    const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v}`;
    parts.push(`EQ ${fmt(eq.subBass)}/${fmt(eq.bass)}/${fmt(eq.mid)}/${fmt(eq.presence)}/${fmt(eq.treble)}`);
  }
  if (settings.noiseGateEnabled) parts.push(chrome.i18n.getMessage("effectNoiseGate"));
  if (settings.mono) parts.push(chrome.i18n.getMessage("effectMono"));
  if (!settings.limiterEnabled) parts.push(chrome.i18n.getMessage("effectLimiterOff"));
  if (settings.multibandCompressor.enabled) parts.push(chrome.i18n.getMessage("effectMultiband"));
  if (settings.deEsser.enabled) parts.push(chrome.i18n.getMessage("effectDeEsser"));
  if (settings.notchFilter.enabled) {
    parts.push(chrome.i18n.getMessage("effectNotch", [String(settings.notchFilter.frequency)]));
  }
  return parts.length > 0 ? parts.join(", ") : chrome.i18n.getMessage("effectNone");
}

async function renderSitesTable(): Promise<void> {
  const all = await getAllSiteSettings();
  const entries = Object.entries(all).filter(
    ([, settings]) =>
      settings.gain !== 1 ||
      !settings.enabled ||
      settings.eq.subBass !== 0 ||
      settings.eq.bass !== 0 ||
      settings.eq.mid !== 0 ||
      settings.eq.presence !== 0 ||
      settings.eq.treble !== 0 ||
      settings.noiseGateEnabled ||
      settings.mono ||
      settings.multibandCompressor.enabled ||
      settings.deEsser.enabled ||
      settings.notchFilter.enabled,
  );

  els.sitesBody.innerHTML = "";
  els.emptyState.hidden = entries.length > 0;
  els.resetAllBtn.hidden = entries.length === 0;

  for (const [origin, settings] of entries.sort(([a], [b]) => a.localeCompare(b))) {
    const tr = document.createElement("tr");

    const originCell = document.createElement("td");
    originCell.className = "site-origin";
    originCell.textContent = origin;

    const gainCell = document.createElement("td");
    const db = gainToDb(settings.gain);
    gainCell.textContent = `${Math.round(settings.gain * 100)}% (${Number.isFinite(db) ? db.toFixed(1) : "-∞"} dB)`;

    const effectsCell = document.createElement("td");
    effectsCell.textContent = describeEffects(settings);

    const enabledCell = document.createElement("td");
    enabledCell.textContent = chrome.i18n.getMessage(settings.enabled ? "yes" : "no");

    const actionCell = document.createElement("td");
    const removeBtn = document.createElement("button");
    removeBtn.className = "remove-btn";
    removeBtn.type = "button";
    removeBtn.textContent = chrome.i18n.getMessage("optionsResetBtn");
    removeBtn.addEventListener("click", async () => {
      await removeSiteSettings(origin);
      await renderSitesTable();
      flashSaved();
    });
    actionCell.appendChild(removeBtn);

    tr.append(originCell, gainCell, effectsCell, enabledCell, actionCell);
    els.sitesBody.appendChild(tr);
  }
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString();
}

async function renderCapturesList(): Promise<void> {
  const result = await chrome.storage.session.get("activeCaptures");
  const captures = (result.activeCaptures as Record<number, string> | undefined) ?? {};
  const entries = Object.entries(captures);

  els.capturesList.innerHTML = "";
  els.capturesEmpty.hidden = entries.length > 0;

  for (const [tabId, origin] of entries) {
    const li = document.createElement("li");
    li.textContent = `${origin} (tab ${tabId})`;
    els.capturesList.appendChild(li);
  }
}

function renderDiagnosticsList(entries: DiagnosticEntry[]): void {
  els.diagnosticsList.innerHTML = "";
  els.diagnosticsEmpty.hidden = entries.length > 0;

  for (const entry of [...entries].reverse()) {
    const li = document.createElement("li");

    const time = document.createElement("span");
    time.className = "diag-time";
    time.textContent = formatTime(entry.ts);

    const level = document.createElement("span");
    level.className = `diag-level diag-level--${entry.level}`;
    level.textContent = entry.level;

    const message = document.createElement("span");
    message.className = "diag-message";
    message.textContent = `[${entry.source}] ${entry.message}`;

    li.append(time, level, message);
    els.diagnosticsList.appendChild(li);
  }
}

async function refreshDiagnostics(): Promise<void> {
  const entries = await getDiagnostics();
  renderDiagnosticsList(entries);
  await renderCapturesList();
}

function setupDiagnosticsPanel(): void {
  els.copyDiagnosticsBtn.addEventListener("click", async () => {
    const entries = await getDiagnostics();
    const text = formatDiagnosticsAsText(entries);
    try {
      await navigator.clipboard.writeText(text || "(empty)");
      els.copyDiagnosticsBtn.textContent = chrome.i18n.getMessage("diagnosticsCopied");
      window.setTimeout(() => {
        els.copyDiagnosticsBtn.textContent = chrome.i18n.getMessage("diagnosticsCopy");
      }, 1200);
    } catch {}
  });

  els.clearDiagnosticsBtn.addEventListener("click", async () => {
    await clearDiagnostics();
    await refreshDiagnostics();
  });

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === "local" && changes.diagnosticLog) void refreshDiagnostics();
    if (areaName === "session" && changes.activeCaptures) void renderCapturesList();
  });
}

function formatDb(value: number): string {
  return chrome.i18n.getMessage("dbSuffix", [`${value > 0 ? "+" : ""}${value}`]);
}

async function init(): Promise<void> {
  const global = await getGlobalSettings();
  els.defaultGain.value = String(global.defaultGain);
  els.defaultGainValue.textContent = `${Math.round(global.defaultGain * 100)}%`;
  els.defaultLimiter.checked = global.defaultLimiterEnabled;
  els.tabCaptureFallback.checked = global.useTabCaptureFallback;
  els.defaultBass.value = String(global.defaultEq.bass);
  els.defaultMid.value = String(global.defaultEq.mid);
  els.defaultTreble.value = String(global.defaultEq.treble);
  els.defaultBassValue.textContent = formatDb(global.defaultEq.bass);
  els.defaultMidValue.textContent = formatDb(global.defaultEq.mid);
  els.defaultTrebleValue.textContent = formatDb(global.defaultEq.treble);
  els.defaultNormalization.checked = global.defaultNormalizationEnabled;
  els.defaultTargetLufs.value = String(global.defaultTargetLufs);
  els.defaultTargetLufsValue.textContent = `${global.defaultTargetLufs} LUFS`;

  els.defaultGain.addEventListener("input", () => {
    const value = Number(els.defaultGain.value);
    els.defaultGainValue.textContent = `${Math.round(value * 100)}%`;
  });

  els.defaultGain.addEventListener("change", async () => {
    await setGlobalSettings({ defaultGain: Number(els.defaultGain.value) });
    flashSaved();
  });

  els.defaultLimiter.addEventListener("change", async () => {
    await setGlobalSettings({ defaultLimiterEnabled: els.defaultLimiter.checked });
    flashSaved();
  });

  els.tabCaptureFallback.addEventListener("change", async () => {
    await setGlobalSettings({ useTabCaptureFallback: els.tabCaptureFallback.checked });
    flashSaved();
  });

  const applyDefaultEq = async () => {
    const eq = {
      subBass: 0,
      bass: Number(els.defaultBass.value),
      mid: Number(els.defaultMid.value),
      presence: 0,
      treble: Number(els.defaultTreble.value),
    };
    els.defaultBassValue.textContent = formatDb(eq.bass);
    els.defaultMidValue.textContent = formatDb(eq.mid);
    els.defaultTrebleValue.textContent = formatDb(eq.treble);
    await setGlobalSettings({ defaultEq: eq });
    flashSaved();
  };

  els.defaultBass.addEventListener("change", applyDefaultEq);
  els.defaultMid.addEventListener("change", applyDefaultEq);
  els.defaultTreble.addEventListener("change", applyDefaultEq);

  els.defaultNormalization.addEventListener("change", async () => {
    await setGlobalSettings({ defaultNormalizationEnabled: els.defaultNormalization.checked });
    flashSaved();
  });

  els.defaultTargetLufs.addEventListener("input", () => {
    els.defaultTargetLufsValue.textContent = `${els.defaultTargetLufs.value} LUFS`;
  });

  els.defaultTargetLufs.addEventListener("change", async () => {
    await setGlobalSettings({ defaultTargetLufs: Number(els.defaultTargetLufs.value) });
    flashSaved();
  });

  els.resetAllBtn.addEventListener("click", async () => {
    const confirmed = window.confirm(chrome.i18n.getMessage("optionsResetAllConfirm"));
    if (!confirmed) return;
    const all = await getAllSiteSettings();
    await Promise.all(Object.keys(all).map((origin) => removeSiteSettings(origin)));
    await renderSitesTable();
    flashSaved();
  });

  void checkIncognitoStatus();

  setupDiagnosticsPanel();
  await refreshDiagnostics();
  await renderSitesTable();
}

async function checkIncognitoStatus(): Promise<void> {
  chrome.extension.isAllowedIncognitoAccess((allowed) => {
    els.incognitoStatus.textContent = chrome.i18n.getMessage(
      allowed ? "incognitoEnabled" : "incognitoDisabled",
    );
  });
}

void init();