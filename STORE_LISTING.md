# Store Listing & Submission Checklist — Sound Enhancer v1.21.2

Copy-paste ready texts and submission checklists for:
- **Microsoft Edge Add-ons** (Partner Center)
- **Opera Add-ons** (addons.opera.com/developer)
- **Firefox Add-ons (AMO)** (addons.mozilla.org/developers)
- **Chrome Web Store** (Developer Dashboard)

---

## Packages produced by `npm run package:all`

| File | Upload to |
|---|---|
| `release/sound-enhancer.zip` | Chrome Web Store, **Microsoft Edge Add-ons**, **Opera Add-ons** |
| `release/sound-enhancer-firefox.zip` | **Firefox Add-ons (AMO)** |
| `release/sound-enhancer-source.zip` | Source code upload for **Firefox Add-ons (AMO)** |

Pre-generated store graphics in `release/store-assets/`:
- `edge-logo-300x300.png` — required 300×300 logo for Microsoft Edge Add-ons
- `store-icon-128x128.png` — 128×128 icon
- `store-icon-512x512.png` — 512×512 high-res icon

---

## Basic info (EN / RU)

**Name** (auto-filled from manifest):
- `Sound Enhancer`

**Short summary (≤ 132 chars — matches `manifest.json` `extDescription`):**
- **EN (114 chars):**
  > Boost tab volume up to 500% with a 5-band EQ, 3D spatial audio, bass saturator, noise gate, and safe peak limiter.
- **RU (122 chars):**
  > Усиление громкости до 500%, 5-полосный эквалайзер, 3D-звук, сатуратор баса, шумоподавитель и лимитер для вкладок браузера.

**Category:** Productivity / Utilities (or Audio & Video / Accessibility depending on store taxonomy)

**Languages:** English (primary), Russian (`_locales/ru/`)

**Privacy Policy URL:**
Host `PRIVACY.md` publicly (e.g. GitHub raw/blob or GitHub Pages URL such as `https://github.com/INTICH082/VolumeBooster/blob/main/PRIVACY.md`) and paste that live URL into every store dashboard.

---

## Detailed description — English (Chromium: Chrome / Edge / Opera)

```
Sound Enhancer boosts audio on any tab up to 500% (+20 dB) with a complete
local DSP audio toolkit and a safety peak limiter to prevent clipping and
distortion.

FEATURES
• Volume boost up to 500% with a smooth perceptual curve and soft-clip peak
  limiter (with clipping warning & high-volume safety advisory above 300%)
• 5-band equalizer: Sub (60 Hz), Bass (250 Hz), Mid (1 kHz), Presence (4 kHz),
  Treble (12 kHz), ±15 dB each, with a live SVG frequency curve
• Ready-made presets: Normal, Music, Podcast, Movie, Bass+
• Noise gate — real signal-based AudioWorklet noise reduction
• Loudness normalization (LUFS) — auto-levels quiet and loud sources toward
  your target loudness
• Mono downmix and L/R stereo balance
• 3D Spatial Audio — Mid/Side stereo widening control
• Bass Saturator — adds subtle low-end harmonics for small speakers
• Advanced DSP tools: 3-band multiband compressor, de-esser, and notch filter
  with 50 Hz / 60 Hz hum presets
• Live 28-band logarithmic spectrum meter
• Per-site memory — saved settings follow each domain automatically
• Keyboard shortcuts (Alt+Shift+Up / Alt+Shift+Down) with on-screen OSD,
  plus Alt+Shift+C to trigger manual tab capture
• Works even on sites that already route audio through Web Audio (such as
  YouTube) via an automatic tab-capture fallback with one-click manual trigger
• Built-in diagnostics panel on the Settings page (local only, copy/clear)
• Automatic idle suspend when media pauses to save CPU and battery
• English and Russian interface with quick language switcher

PRIVACY
Zero data collection, no analytics, no ads, no external network requests.
All audio processing and fonts are 100% local in your browser.
```

## Detailed description — English (Firefox Add-ons / AMO)

Use the same text as above, replacing the `tab-capture` bullets with:

```
• Keyboard shortcuts (Alt+Shift+Up / Alt+Shift+Down) with on-screen OSD
• Processes audio directly via the Web Audio API (note: Firefox does not
  provide tabCapture/offscreen APIs, so sites that restrict direct Web Audio
  attachment or cross-origin media without CORS cannot be captured via fallback)
```

## Detailed description — Русский (для Edge / Opera / Firefox)

```
Sound Enhancer усиливает громкость звука на любой вкладке до 500% (+20 дБ)
и включает полный набор локальной DSP-обработки с пиковым лимитером для
защиты от клиппинга и искажений.

ВОЗМОЖНОСТИ
• Усиление громкости до 500% с плавной перцептивной кривой и мягким пиковым
  лимитером (с индикацией клиппинга и предупреждением выше 300%)
• 5-полосный эквалайзер: Саб (60 Гц), Бас (250 Гц), Середина (1 кГц),
  Присутствие (4 кГц), Верх (12 кГц), ±15 дБ, с живой SVG-кривой
• Готовые пресеты: Обычный, Музыка, Подкаст, Кино, Бас+
• Шумоподавитель (Noise Gate) на базе AudioWorklet
• Нормализация громкости (LUFS) с настройкой целевого уровня
• Моно-режим и стереобаланс (L/R)
• 3D Пространственный звук (расширение стереобазы Mid/Side)
• Сатуратор баса (синтез гармоник для компактных динамиков)
• Продвинутая обработка: 3-полосный многополосный компрессор, де-эссер и
  Notch-фильтр с пресетами 50 Гц / 60 Гц
• Живой 28-полосный логарифмический спектроанализатор
• Память настроек отдельно для каждого сайта
• Горячие клавиши Alt+Shift+Up / Alt+Shift+Down с экранным OSD-индикатором
• Панель локальной диагностики на странице настроек
• Автоматическая приостановка обработки на паузе для экономии CPU и батареи
• Интерфейс на русском и английском языках с быстрым переключением

ПРИВАТНОСТЬ
Расширение не собирает и не передаёт никакие данные, не содержит аналитики,
рекламы и сторонних сетевых запросов. Вся обработка и шрифты — 100% локально.
```

*(Для Chromium-версий Edge/Opera можно добавить пункт про резервный захват вкладки `tabCapture` и горячую клавишу `Alt+Shift+C`; для Firefox честно указать, что Firefox не поддерживает `tabCapture`/`offscreen` и используется прямой Web Audio.)*

---

## Permission justifications (for all stores)

- **Data collection:** None (`data_collection_permissions.required: ["none"]` in Firefox manifest).
- **Single purpose:** "Boosts and processes tab audio volume, equalization, and related sound effects, entirely locally in the browser."
- **`host_permissions: <all_urls>`:**
  > The extension processes audio on whichever website the user is currently watching or listening to. Broad host access is required because it cannot know those domains in advance.
- **`storage`:**
  > Stores per-site audio settings, global defaults, UI language preference, and the local diagnostics log.
- **`activeTab` / `scripting`:**
  > Identifies the active tab when adjusting audio from the popup, keyboard shortcuts, or toolbar context menu.
- **`contextMenus`:**
  > Adds a right-click action on the toolbar icon to reset the current tab's volume boost to 100%.
- **`tabCapture` (Chrome / Edge / Opera only; omitted in Firefox):**
  > Fallback audio path for sites whose own scripts already claim the media element for Web Audio processing (a browser-level one-time connection restriction). Triggered only in response to direct user actions (opening the popup, pressing the capture shortcut, or clicking the manual capture button).
- **`offscreen` (Chrome / Edge / Opera only; omitted in Firefox):**
  > Required by Chromium Manifest V3 to process the `tabCapture` audio stream, because service workers cannot access media/audio APIs directly.

---

## Store-specific checklists

### 1. Microsoft Edge Add-ons
- Upload `release/sound-enhancer.zip` in Partner Center.
- Upload `release/store-assets/edge-logo-300x300.png` as the store logo (300×300 PNG).
- Add at least 1 screenshot (`1280×800` or `640×400`), ideally 3–5.
- Paste the privacy policy URL, short summary, detailed description (EN + optional RU), and permission justifications.
- Developer registration for Edge Add-ons is free.

### 2. Opera Add-ons
- Upload `release/sound-enhancer.zip` in `addons.opera.com/developer` (`minimum_chrome_version: "120"` maps to Opera 106+).
- Provide screenshots (`1280×800` or `640×400`), icon (`128×128` — `release/store-assets/store-icon-128x128.png` if requested separately), privacy policy URL, and permission justifications (`<all_urls>`, `tabCapture`, `offscreen`).
- Developer registration for Opera Add-ons is free.

### 3. Firefox Add-ons (AMO)
- Upload `release/sound-enhancer-firefox.zip` in `addons.mozilla.org/developers`.
- **Before the first upload:** confirm `browser_specific_settings.gecko.id` in `scripts/copy-static.mjs` (currently `"sound-enhancer@intich082.github.io"`). It cannot be changed after first publication.
- When AMO asks **"Does your add-on require source code?"**, select **Yes** (bundles are minified by esbuild) and upload `release/sound-enhancer-source.zip`.
- **Notes to Reviewer / Build Instructions:**
  ```
  Environment: Node.js 20+ (packaged with Node 26 / npm 11)
  Commands:
    npm ci
    npm run package:firefox
  Output:
    dist-firefox/
    release/sound-enhancer-firefox.zip

  Note: Firefox does not support tabCapture/offscreen APIs, so the Firefox
  build omits those permissions and offscreen files and runs exclusively via
  the direct Web Audio API path.
  ```
- Recommended before submitting (when online):
  ```
  npx addons-linter release/sound-enhancer-firefox.zip
  ```
  and load `dist-firefox/manifest.json` via `about:debugging` → **This Firefox** → **Load Temporary Add-on** to smoke-test popup layout, vertical EQ sliders, language switch, and two-click reset.
- Note: the built-in Handbook (`guide/guide.html`) body copy is currently Russian-only even when the UI is switched to English — consider translating it in a future update or mentioning it in the listing if needed.

---

## Screenshots to prepare (recommended for all stores)
1. Popup open on a real media site: boost slider active, spectrum meter lit, 5-band EQ curve visible.
2. Effects section expanded: limiter, noise gate, LUFS normalization, 3D Spatial Audio, Bass Saturator.
3. Advanced section expanded: multiband compressor, de-esser, notch filter (50/60 Hz).
4. Settings & Diagnostics page (`options/options.html`): defaults, per-site table, diagnostics panel.
