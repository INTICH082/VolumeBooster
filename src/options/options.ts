import {
  getAllSiteSettings,
  getGlobalSettings,
  removeSiteSettings,
  setGlobalSettings,
} from "../lib/storage";
import { gainToDb, type SiteSettings } from "../lib/types";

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
  sitesBody: document.getElementById("sites-body") as HTMLTableSectionElement,
  emptyState: document.getElementById("empty-state") as HTMLElement,
  saveIndicator: document.getElementById("save-indicator") as HTMLElement,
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
  if (settings.eq.bass !== 0 || settings.eq.mid !== 0 || settings.eq.treble !== 0) {
    parts.push(`EQ ${settings.eq.bass >= 0 ? "+" : ""}${settings.eq.bass}/${settings.eq.mid >= 0 ? "+" : ""}${settings.eq.mid}/${settings.eq.treble >= 0 ? "+" : ""}${settings.eq.treble}`);
  }
  if (settings.noiseGateEnabled) parts.push(chrome.i18n.getMessage("effectNoiseGate"));
  if (settings.mono) parts.push(chrome.i18n.getMessage("effectMono"));
  if (!settings.limiterEnabled) parts.push(chrome.i18n.getMessage("effectLimiterOff"));
  return parts.length > 0 ? parts.join(", ") : chrome.i18n.getMessage("effectNone");
}

async function renderSitesTable(): Promise<void> {
  const all = await getAllSiteSettings();
  const entries = Object.entries(all).filter(
    ([, settings]) =>
      settings.gain !== 1 ||
      !settings.enabled ||
      settings.eq.bass !== 0 ||
      settings.eq.mid !== 0 ||
      settings.eq.treble !== 0 ||
      settings.noiseGateEnabled ||
      settings.mono,
  );

  els.sitesBody.innerHTML = "";
  els.emptyState.hidden = entries.length > 0;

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
      bass: Number(els.defaultBass.value),
      mid: Number(els.defaultMid.value),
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

  await renderSitesTable();
}

void init();