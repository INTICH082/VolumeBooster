# Privacy Policy — Sound Enhancer

Last updated: 2026-08-19

## Summary

Sound Enhancer does not collect, transmit, sell, or share any user data. All
audio processing happens locally in your browser. The extension has no
backend server and makes no network requests of its own.

## What the extension does

Sound Enhancer boosts tab audio volume, and applies a 3-band equalizer,
noise gate, mono downmix, stereo balance, and loudness (LUFS) normalization
— all by processing sound through the Web Audio API directly in your
browser, with a safety limiter so boosted audio doesn't clip or distort.

For the small number of sites whose own scripts already claim the audio
element for their own Web Audio processing (a browser-level restriction —
an element can only be connected to Web Audio once, ever), the extension
falls back to `chrome.tabCapture` to capture and process the tab's audio
stream instead. This fallback is only ever triggered in direct response to
something you do (opening the popup, using the keyboard shortcut, or the
right-click menu item) — never silently in the background without your
involvement.

## Data collected

None. Specifically:

- **No audio, video, or tab content is ever recorded, saved, or transmitted
  anywhere.** Audio captured via `chrome.tabCapture` (for the fallback path
  above) is processed entirely in memory, in an offscreen document, and
  routed straight back to your speakers — it is never written to disk or
  sent over the network.
- **No browsing history, page content, or personal information is read or
  stored**, beyond the minimum needed to remember your own per-site volume/
  EQ/effects preferences (see below).
- **No analytics, telemetry, or crash-reporting SDKs** are included.
- **No third-party scripts, trackers, or ad networks** are embedded.
- The built-in diagnostics log (visible on the Settings page, useful when
  troubleshooting a specific site) never leaves your device either — it's
  local browser storage you can view, copy, or clear yourself at any time.

## What is stored, and where

The only data the extension stores is your own preferences and local
diagnostic log:

- Per-site settings (boost level, EQ, noise gate, mono, balance,
  normalization, enabled/disabled)
- Global defaults you configure on the Settings page
- A short rolling log of recent capture-related events (last ~60 entries),
  purely for your own troubleshooting

This is stored using the browser's built-in `chrome.storage` API
(`storage.sync` when available — so it can follow you across your own
signed-in Chrome instances via Google's own sync; Sound Enhancer has no
part in that transport — otherwise `storage.local`). It never leaves your
browser through any channel controlled by this extension.

## Why each permission is needed

| Permission | Why it's needed |
|---|---|
| `storage` | Save your per-site volume/EQ/effects preferences and the local diagnostics log. |
| `activeTab` | Identify the tab you're adjusting when you use the popup, and support the keyboard-shortcut and right-click recovery paths described above. |
| `scripting` | Inject the audio-processing script into the page you're viewing. |
| `host_permissions: <all_urls>` | The extension needs to run on whatever site you're currently watching/listening to — it can't know in advance which site that will be. |
| `tabCapture` | Fallback path for sites that already claim the audio element for their own Web Audio processing (see "What the extension does" above). Only ever triggered by something you directly do. |
| `offscreen` | Required by Chrome to process the `tabCapture` audio stream in Manifest V3 (service workers cannot access media APIs directly). |
| `contextMenus` | Adds a right-click option on the toolbar icon to quickly reset volume to 100%. |

## Incognito mode

Like every Chrome extension, Sound Enhancer is disabled in Incognito
windows by default — Chrome never enables this automatically, for your
privacy. You can turn it on yourself at `chrome://extensions` → Sound
Enhancer → Details → "Allow in Incognito." The Settings page shows your
current status either way.

## Changes to this policy

If this policy changes, the updated version will be included in the
extension's source repository and published alongside the corresponding
version update.

## Contact

For questions about this policy, open an issue in the project repository.
