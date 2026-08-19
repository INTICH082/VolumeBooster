# Chrome Web Store — Listing Checklist

Copy-paste ready content for the Developer Dashboard
(https://chrome.google.com/webstore/devconsole).

## Basic info

**Name** (auto-filled from manifest, don't need to retype):
Sound Enhancer — Boost, EQ & Noise Gate

**Summary** (132 char limit, shown in search results):
> Boost tab volume beyond 100%, EQ, noise gate, mono & balance, loudness
> normalization. Safe limiter, per-site memory.

**Category**: Productivity (or "Tools" if offered as a separate option)

**Language**: English (primary) — add Russian as an additional listing
language once you have the store console open; the extension's own UI
already supports both via `_locales/`.

## Detailed description (long-form, no strict char limit but keep it scannable)

```
Sound Enhancer boosts audio on any tab beyond your speaker or headphone
ceiling — with a full audio toolkit and a safety limiter so boosted audio
never clips or distorts.

FEATURES
• Volume boost up to 500%, with a soft-clip limiter that only touches true
  peaks — quiet and mid-level audio stays untouched
• 3-band equalizer: bass / mid / treble, ±15 dB each, with a live curve
  so you can see what you're doing
• Noise gate — real signal-based noise reduction, not a gimmick toggle
• Loudness normalization (LUFS) — auto-levels quiet and loud sources
  toward a target you choose, so volume doesn't jump between sites
• Mono downmix and L/R balance — useful for one-sided hearing loss or
  fixing an unbalanced mix
• Ready-made presets: Music, Podcast/Voice, Movie, Bass+
• Live frequency-spectrum meter (28-band, log-scaled) and current-loudness
  readout
• Per-site memory — set it once per site, it stays that way
• Works even on sites that already process audio themselves (like YouTube)
  via an automatic tab-capture fallback, recoverable with one click if it
  doesn't kick in on its own
• Built-in diagnostics panel — see exactly what happened if a site gives
  you trouble, and copy the log with one click when asking for help
• Automatically pauses audio processing on silent/idle tabs to save CPU
  and battery — resumes instantly when playback starts again

PRIVACY
No data collection, no analytics, no ads, no network requests. Everything
runs locally in your browser, including the built-in diagnostics log. Full
privacy policy: [link to hosted PRIVACY.md — see "Before you submit" below]

PERMISSIONS
This extension requests broad host permissions (all sites) because it needs
to work on whatever page you're currently watching or listening to — it has
no way to know that in advance. See the privacy policy for a full breakdown
of every permission and why it's needed.
```

## Screenshots (1280×800 or 640×400, need at least 1, ideally 3-5)

You said you'll handle these yourself — for reference, the most useful
shots tend to be:
1. Popup open on a real site, slider boosted, VU meter + live EQ curve
   active
2. The equalizer + presets area, mid-adjustment
3. Options page: per-site table + diagnostics panel
4. The loudness-normalization / balance controls, since they're less
   obvious from the name alone

## Promotional images (optional, you're generating these yourself)

- Small tile: 440×280
- Marquee: 1400×560

## Privacy practices tab (required as of the current CWS dashboard)

You'll be asked to declare data usage. Answers based on this extension:

- **Does the item collect or use user data?** No
- **Purpose**: N/A (nothing collected)
- **Single Purpose description**: "Boosts and processes tab audio volume,
  equalization, and related sound effects, entirely locally."

## Permission justifications (required text boxes for sensitive permissions)

**host_permissions `<all_urls>`:**
> The extension processes audio on whatever site the user is currently
> using. Since this could be any website, broad host access is required to
> inject the audio-processing script regardless of which site is active.

**`tabCapture`:**
> Fallback audio path for sites whose own page scripts already claim the
> media element for Web Audio processing (a browser-level one-time-connection
> restriction), which otherwise silently blocks the extension's normal
> per-element audio boosting. Only triggered in direct response to a user
> action (opening the extension popup, a keyboard shortcut, or the
> right-click menu item) — never automatically in the background without
> user involvement.

**`offscreen`:**
> Required by Manifest V3 to process the `tabCapture` audio stream, since
> service workers cannot access media/audio APIs directly.

**`scripting` / `activeTab`:**
> Used to inject the audio-processing script into the active tab, identify
> which tab the user is adjusting from the popup, and support the keyboard
> shortcut / right-click recovery paths for the tabCapture fallback above.

## Before you submit

1. **Host `PRIVACY.md` somewhere public** (GitHub Pages, a gist, or any
   static page) and paste that URL into the "Privacy policy URL" field —
   the Dashboard requires a live URL, not just a bundled file.
2. Run `npm run package` for a fresh `release/sound-enhancer.zip` and upload
   that (not the source folder).
3. New Chrome Web Store developer accounts pay a one-time $5 registration fee.
4. First-time review typically takes a few days to ~2 weeks; expect at least
   one round of questions given the `tabCapture` + broad host permissions —
   the justification text above should cover the likely questions.
5. Before submitting, do a final smoke test on a handful of real, different
   sites (not just one) — a past internal regression here only showed up
   when testing beyond a single site, so it's worth the extra ten minutes
   before this goes out publicly.