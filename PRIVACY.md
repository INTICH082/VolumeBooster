# Privacy Policy — Sound Enhancer

Last updated: 2026-12-26

## Summary

Sound Enhancer does not collect, transmit, sell, or share any user data. All
audio processing happens locally in your browser. The extension has no
backend server and makes no network requests of its own.

## What the extension does

Sound Enhancer boosts tab audio volume up to 500% and provides a local
audio toolkit powered by the Web Audio API:

- 5-band equalizer (60 Hz, 250 Hz, 1 kHz, 4 kHz, 12 kHz, ±15 dB)
- Soft-clip peak limiter
- Noise gate (`AudioWorklet`)
- Loudness normalization (LUFS)
- Mono downmix and L/R stereo balance
- 3D spatial audio (Mid/Side stereo widening)
- Psychoacoustic bass saturator
- 3-band multiband compressor, de-esser, and notch filter (including 50/60 Hz hum presets)
- Presets: Normal, Music, Podcast, Movie, Bass+
- Per-site saved settings and a 28-band spectrum meter

### Tab capture fallback (Chromium browsers only)

On **Google Chrome, Microsoft Edge, and Opera**, for sites whose own scripts
already claim the `<audio>`/`<video>` element for Web Audio processing (a
browser-level one-time connection restriction), the extension can fall back to
`tabCapture` + an `offscreen` document to process the tab's audio stream in
memory. This fallback is only triggered in direct response to a user action
(opening the popup, using the keyboard shortcut, or clicking the manual
capture button) — never silently in the background without user involvement.

On **Mozilla Firefox**, the `tabCapture` and `offscreen` APIs are not
supported by the browser, so the Firefox build omits those permissions and
processes audio exclusively via the direct Web Audio API path.

## Data collected

None. Specifically:

- **No audio, video, or tab content is ever recorded, saved, or transmitted
  anywhere.** Audio processed directly or via `tabCapture` (Chromium only) is
  handled strictly in memory and routed back to your speakers — it is never
  written to disk or sent over the network.
- **No browsing history, page content, or personal information is read or
  stored**, beyond the minimum origin key (`https://example.com`) needed to
  remember your own per-site audio preferences.
- **No analytics, telemetry, or crash-reporting SDKs** are included.
- **No third-party scripts, trackers, or ad networks** are embedded. Fonts
  are bundled locally inside the extension package.
- The built-in diagnostics log (visible on the Settings page, useful when
  troubleshooting a specific site) never leaves your device — it lives in
  local browser storage and can be copied or cleared at any time.

## What is stored, and where

The only data the extension stores is your own preferences and local
diagnostic log:

- Per-site settings (boost level, enabled state, EQ, limiter, noise gate,
  mono, balance, normalization, 3D spatial audio, bass saturator, multiband
  compressor, de-esser, notch filter)
- Global defaults and UI language preference configured on the Settings page
- A short rolling log of recent capture-related events (last 60 entries) for
  local troubleshooting
- Active tab-capture session IDs in ephemeral `storage.session` memory
  (Chromium browsers only, cleared when the browser closes)

Preferences are stored using the browser's built-in `storage` API
(`storage.sync` when available — synced only by your browser vendor's own
account sync, if you turned it on; Sound Enhancer has no part in that
transport — otherwise `storage.local`). Nothing leaves your browser through
any channel controlled by this extension.

## Why each permission is needed

| Permission | Browsers | Why it's needed |
|---|---|---|
| `storage` | Chrome, Edge, Opera, Firefox | Save your per-site audio preferences, global defaults, language choice, and local diagnostics log. |
| `activeTab` | Chrome, Edge, Opera, Firefox | Identify the tab you're adjusting when using the popup, keyboard shortcuts, or toolbar context menu. |
| `scripting` | Chrome, Edge, Opera, Firefox | Support script/audio-processing access on the active tab when needed. |
| `host_permissions: <all_urls>` | Chrome, Edge, Opera, Firefox | The extension must work on whatever website you are watching or listening to — it cannot know those sites in advance. |
| `contextMenus` | Chrome, Edge, Opera, Firefox | Adds a right-click option on the toolbar icon to quickly reset the current tab to 100%. |
| `tabCapture` | Chrome, Edge, Opera only | Fallback audio path for sites that already claim the media element for their own Web Audio processing. Omitted from the Firefox build. |
| `offscreen` | Chrome, Edge, Opera only | Required by Chromium Manifest V3 to process the `tabCapture` audio stream, because service workers have no audio/DOM APIs. Omitted from the Firefox build. |

## Private / Incognito mode

Like every browser extension, Sound Enhancer is disabled in Private /
Incognito windows by default. You can enable it manually on your browser's
extensions page (`chrome://extensions`, `edge://extensions`,
`opera://extensions`, or `about:addons`). The Settings page shows the
current status.

## Changes to this policy

If this policy changes, the updated version will be included in the
extension's source repository and published alongside the corresponding
version update.

## Contact

For questions about this policy, open an issue in the project repository:
https://github.com/INTICH082/VolumeBooster/issues
