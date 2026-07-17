import {
  getAllSiteSettings,
  getGlobalSettings,
  removeSiteSettings,
  setGlobalSettings,
} from "../lib/storage";
import { gainToDb } from "../lib/types";

const els = {
  defaultGain: document.getElementById("default-gain") as HTMLInputElement,
  defaultGainValue: document.getElementById("default-gain-value") as HTMLOutputElement,
  defaultLimiter: document.getElementById("default-limiter") as HTMLInputElement,
  tabCaptureFallback: document.getElementById("tabcapture-fallback") as HTMLInputElement,
  sitesBody: document.getElementById("sites-body") as HTMLTableSectionElement,
  emptyState: document.getElementById("empty-state") as HTMLElement,
  saveIndicator: document.getElementById("save-indicator") as HTMLElement,
};

let saveIndicatorTimeout: number | undefined;

function flashSaved(): void {
  els.saveIndicator.textContent = "Сохранено";
  els.saveIndicator.classList.add("is-visible");
  window.clearTimeout(saveIndicatorTimeout);
  saveIndicatorTimeout = window.setTimeout(() => {
    els.saveIndicator.classList.remove("is-visible");
  }, 1200);
}

async function renderSitesTable(): Promise<void> {
  const all = await getAllSiteSettings();
  const entries = Object.entries(all).filter(([, settings]) => settings.gain !== 1 || !settings.enabled);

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

    const limiterCell = document.createElement("td");
    limiterCell.textContent = settings.limiterEnabled ? "вкл" : "выкл";

    const enabledCell = document.createElement("td");
    enabledCell.textContent = settings.enabled ? "да" : "нет";

    const actionCell = document.createElement("td");
    const removeBtn = document.createElement("button");
    removeBtn.className = "remove-btn";
    removeBtn.type = "button";
    removeBtn.textContent = "Сбросить";
    removeBtn.addEventListener("click", async () => {
      await removeSiteSettings(origin);
      await renderSitesTable();
      flashSaved();
    });
    actionCell.appendChild(removeBtn);

    tr.append(originCell, gainCell, limiterCell, enabledCell, actionCell);
    els.sitesBody.appendChild(tr);
  }
}

async function init(): Promise<void> {
  const global = await getGlobalSettings();
  els.defaultGain.value = String(global.defaultGain);
  els.defaultGainValue.textContent = `${Math.round(global.defaultGain * 100)}%`;
  els.defaultLimiter.checked = global.defaultLimiterEnabled;
  els.tabCaptureFallback.checked = global.useTabCaptureFallback;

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

  await renderSitesTable();
}

void init();