# Text Mood DJ — Design System & Implementation Spec

Target stack: Vite 7, React 19, TypeScript, Tailwind 3 (plus the existing `axios`). The spec keeps the API contract and `api.ts` behaviour (localStorage session plus the `X-Session-Id` header) intact. The problems it fixes are listed in [`UI_AUDIT.md`](./UI_AUDIT.md).

**Direction: "night-club booth, editorial type."** A near-black, constant reading surface. The detected mood shows up as **one accent colour** in three places: the ambient glow behind the page, the Deck border and meters, and the mood name. Hardware cues (segmented LED meters, a cue/Play button, an "online" lamp) stay small. Typography does the heavy lifting: one confident display face and one neutral text face. Nothing decorative competes with the text box or the track.

---

## 1. Principles

1. **Type → mood → track, in that order of visual weight.** The composer and the result Deck are the only two "hero" objects. Everything else is secondary text.
2. **Readability never depends on the mood.** Text sits on fixed dark surfaces. Mood colour is an accent, never a page background behind text.
3. **Be honest about the data.** The backend's `confidence` is `random.uniform(...)` in a fixed range per mood (`backend/mood_simple.py`), so it is **never shown, drawn or announced**: re-running the same text would change the number. The readout instead explains the result deterministically: it highlights the keyword that triggered the mood ("Heard “happy”") or says "No mood keywords found". Energy, tempo and brightness are a *typical profile for the mood*, labelled as such. The detector is described as keyword-based.
4. **Never look frozen.** Every request has a visible phase, a cold-start explanation, a timeout and a retry.
5. **Every control is keyboard- and touch-first.** Focus is visible, targets are ≥44 px on touch, and everything that moves respects `prefers-reduced-motion`.

---

## 2. Color tokens

All ratios were computed with the WCAG 2.x relative-luminance formula. Text tokens need ≥4.5:1; UI parts, meters, control borders and large text need ≥3:1.

### 2.1 Base (constant, dark)

| Token | Hex | Use | Contrast notes |
|---|---|---|---|
| `--bg` | `#0B0D12` | Page | — |
| `--surface-1` | `#12151C` | Panels (composer, history) | — |
| `--surface-2` | `#191D26` | Deck, inputs | — |
| `--surface-3` | `#222733` | Hover / pressed rows, chips | — |
| `--border` | `#2C3240` | Decorative dividers and panel outlines | decorative only |
| `--border-control` | `#646D80` | Textarea, chip and ghost-button outlines, unlit LED segment outline | 3.51 on s1, 3.25 on s2 ✓ (≥3) |
| `--led-off` | `#2A303C` | Unlit LED segment fill (the outline carries the 3:1) | 1.38 on s1 (fill only; decorative) |
| `--text` | `#F3F4F6` | Primary text | 16.6 on s1, 13.6 on s3 ✓ |
| `--text-muted` | `#B4BAC6` | Secondary text, labels | 9.4 on s1, 7.7 on s3 ✓ |
| `--text-subtle` | `#8A92A3` | Meta (timestamps, counters) | 5.85 on s1, 4.78 on s3 ✓. **Never place it over the glow.** |
| `--focus` | `#E8EAEE` | Focus ring (mood-independent) | ≥12 on every surface ✓ |
| `--danger` | `#FF8A80` | Error text and icon | 8.0 on s1 ✓ |
| `--danger-soft` | `#39262C` | Error panel fill | — |
| `--ok` | `#7EE0A1` | "Online" lamp | ≥3 on bg ✓ |

### 2.2 Mood accents (one per backend label)

| Mood | `--accent` (fills, meters, rings) | on s1 / s2 / s3 | `--accent-text` (mood name, links, chip text) | on s1 / s2 / s3 | `--on-accent` = `#0B0D12` on accent | `--accent-soft` (14 % tint on s2) | `--glow` (18 % on bg) |
|---|---|---|---|---|---|---|---|
| joy | `#F5C542` | 11.3 / 10.4 / 9.2 | `#F7D06A` | 12.3 / 11.4 / 10.1 | 12.0 | `#38352A` | `#352E1B` |
| love | `#FF6B9A` | 6.8 / 6.3 / 5.6 | `#FF8DB1` | 8.4 / 7.8 / 6.9 | 7.2 | `#392836` | `#371E2A` |
| sadness | `#5B9DFF` | 6.7 / 6.2 / 5.5 | `#86B7FF` | 8.9 / 8.2 / 7.3 | 7.1 | `#222F44` | `#19273D` |
| anger | `#FF5A4E` | 5.9 / 5.5 / 4.9 | `#FF8A80` | 8.0 / 7.4 / 6.5 | 6.3 | `#39262C` | `#371B1D` |
| fear | `#A78BFA` | 6.7 / 6.2 / 5.5 | `#BFAAFC` | 9.0 / 8.3 / 7.4 | 7.1 | `#2D2C44` | `#27243C` |
| surprise | `#22D3EE` | 10.1 / 9.3 / 8.3 | `#5EE3F5` | 12.0 / 11.1 / 9.8 | 10.8 | `#1A3642` | `#0F313A` |
| disgust | `#9CCB3B` | 9.6 / 8.9 / 7.8 | `#B5DA6A` | 11.5 / 10.6 / 9.4 | 10.2 | `#2B3529` | `#252F19` |
| neutral (result: no keywords) | `#9AA4B2` | 7.2 / 6.7 / 5.9 | `#B8C0CB` | 10.0 / 9.2 / 8.1 | 7.7 | `#2B303A` | `#25282F` |
| **idle** (brand, before the first result; not a mood) | `#E879F9` | 7.4 / 6.9 / 6.1 | `#F0A6FB` | 10.1 / 9.3 / 8.2 | 7.9 | `#36243F` | `#361D3D` |

Rules:
- **Idle is a brand accent, not a mood.** Fuchsia was picked because it is not used by any of the 8 moods (love is a red-pink, fear a blue-violet), so the first paint is colourful without implying a result. On its glow, `--text-subtle` is 4.8:1 and `--text-muted` 7.7:1. `--accent-text` on its soft tint is 7.8:1.
- `--accent-text` on `--accent-soft` stays ≥4.9:1 for every mood (worst case, anger, uses `--accent-text`). Chip and tag text therefore always uses `--accent-text`, never `--accent`.
- On the glow (worst point, 22 % mix), `--text` ≥11:1 and `--text-muted` ≥6.2:1. `--text-subtle` drops to 3.9 for joy, so **no subtle text in the header/glow area**.
- The focus ring is `--focus`, not the accent, so it is equally visible for every mood.
- `--accent-line` is `color-mix(in srgb, var(--accent) 45%, var(--surface-2))` (decorative Deck border; the state is also conveyed by text).
- Colour never carries meaning on its own. The mood is always named in text, and meters always print their value.
- Brand colours (YouTube red) are **not** used. External links are neutral ghost buttons.

### 2.3 How mood transitions work

```css
/* tokens.css */
@property --accent      { syntax: '<color>'; inherits: true; initial-value: #E879F9; }  /* idle */
@property --accent-text { syntax: '<color>'; inherits: true; initial-value: #F0A6FB; }
@property --accent-soft { syntax: '<color>'; inherits: true; initial-value: #36243F; }
@property --glow        { syntax: '<color>'; inherits: true; initial-value: #361D3D; }

:root {
  color-scheme: dark;
  --bg:#0B0D12; --surface-1:#12151C; --surface-2:#191D26; --surface-3:#222733;
  --border:#2C3240; --border-control:#646D80; --led-off:#2A303C;
  --text:#F3F4F6; --text-muted:#B4BAC6; --text-subtle:#8A92A3;
  --focus:#E8EAEE; --danger:#FF8A80; --danger-soft:#39262C; --ok:#7EE0A1;
  --on-accent:#0B0D12;
  --ease-standard: cubic-bezier(.2,0,0,1);
  --ease-exit: cubic-bezier(.4,0,1,1);
  --dur-fast:120ms; --dur-base:200ms; --dur-slow:400ms; --dur-mood:700ms;
  transition: --accent var(--dur-mood) var(--ease-standard),
              --accent-text var(--dur-mood) var(--ease-standard),
              --accent-soft var(--dur-mood) var(--ease-standard),
              --glow var(--dur-mood) var(--ease-standard);
}
:root[data-mood="joy"]      { --accent:#F5C542; --accent-text:#F7D06A; --accent-soft:#38352A; --glow:#352E1B; }
:root[data-mood="love"]     { --accent:#FF6B9A; --accent-text:#FF8DB1; --accent-soft:#392836; --glow:#371E2A; }
:root[data-mood="sadness"]  { --accent:#5B9DFF; --accent-text:#86B7FF; --accent-soft:#222F44; --glow:#19273D; }
:root[data-mood="anger"]    { --accent:#FF5A4E; --accent-text:#FF8A80; --accent-soft:#39262C; --glow:#371B1D; }
:root[data-mood="fear"]     { --accent:#A78BFA; --accent-text:#BFAAFC; --accent-soft:#2D2C44; --glow:#27243C; }
:root[data-mood="surprise"] { --accent:#22D3EE; --accent-text:#5EE3F5; --accent-soft:#1A3642; --glow:#0F313A; }
:root[data-mood="disgust"]  { --accent:#9CCB3B; --accent-text:#B5DA6A; --accent-soft:#2B3529; --glow:#252F19; }
:root[data-mood="neutral"]  { --accent:#9AA4B2; --accent-text:#B8C0CB; --accent-soft:#2B303A; --glow:#25282F; }
:root[data-mood="idle"], :root:not([data-mood]) { --accent:#E879F9; --accent-text:#F0A6FB; --accent-soft:#36243F; --glow:#361D3D; }

body { background: var(--bg); color: var(--text); }
.ambient {               /* one fixed layer, no background-attachment:fixed */
  position: fixed; inset: 0; z-index: -1; pointer-events: none;
  background: radial-gradient(60rem 36rem at 50% -8rem, var(--glow), transparent 70%);
}
@media (prefers-reduced-motion: reduce) {
  :root { transition: none; }
  *, *::before, *::after { animation-duration: .01ms !important; animation-iteration-count: 1 !important;
                           transition-duration: .01ms !important; scroll-behavior: auto !important; }
}
```

- `App` sets `document.documentElement.dataset.mood = mood` **only on success**. It keeps the previous mood while analyzing and on error, and uses `idle` (brand fuchsia) until the first result. `index.html` ships `<html data-mood="idle">` so the first paint already has it.
- Registered custom properties interpolate smoothly in Chrome, Edge, Safari 16.4+ and Firefox 128+. Older browsers swap instantly, which is acceptable.
- `<meta name="theme-color">` stays `#0B0D12`; it is not updated per mood.

### 2.4 Tailwind mapping (`tailwind.config.js`)

```js
theme: { extend: {
  colors: {
    bg: 'var(--bg)', s1: 'var(--surface-1)', s2: 'var(--surface-2)', s3: 'var(--surface-3)',
    line: 'var(--border)', control: 'var(--border-control)',
    fg: 'var(--text)', muted: 'var(--text-muted)', subtle: 'var(--text-subtle)',
    accent: 'var(--accent)', 'accent-fg': 'var(--accent-text)', 'accent-soft': 'var(--accent-soft)',
    'on-accent': 'var(--on-accent)', focus: 'var(--focus)', danger: 'var(--danger)', 'danger-soft': 'var(--danger-soft)', ok: 'var(--ok)',
  },
  fontFamily: {
    display: ['"Space Grotesk Variable"', 'ui-sans-serif', 'system-ui', 'sans-serif'],
    sans: ['"Inter Variable"', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
  },
  borderRadius: { sm: '8px', md: '12px', lg: '16px', xl: '20px' },
  transitionTimingFunction: { standard: 'cubic-bezier(.2,0,0,1)', exit: 'cubic-bezier(.4,0,1,1)' },
  transitionDuration: { fast: '120ms', base: '200ms', slow: '400ms' },
}}
```

Opacity modifiers such as `bg-accent/20` do not work with `var()` colours. Use the precomputed `accent-soft` instead.

---

## 3. Typography

**Fonts**, self-hosted through `@fontsource-variable` (latin subset, woff2, `font-display: swap`, about 30–50 KB each):
- **Space Grotesk Variable** (`@fontsource-variable/space-grotesk`) for the display: wordmark, mood name, section titles. Its geometric, slightly mechanical feel suits the DJ-booth direction.
- **Inter Variable** (`@fontsource-variable/inter`) for text: body, UI, numbers (`font-variant-numeric: tabular-nums` for %, counters and timers).
- Fallback: `ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. If adding dependencies is undesirable, the system stack alone is an acceptable degradation, and every size and weight below still applies.

Import both in `main.tsx`: `import '@fontsource-variable/inter'; import '@fontsource-variable/space-grotesk';`

| Token | Font | Size / line-height | Weight / tracking | Use |
|---|---|---|---|---|
| `display` | Space Grotesk | `clamp(2.25rem, 1.6rem + 2.6vw, 3.5rem)` / 1.0 | 600 / −0.02em | Mood name in the Deck |
| `title` | Space Grotesk | 1.25rem / 1.3 (desktop 1.375rem) | 600 / −0.01em | Panel headings ("How are you feeling?", "Recent moods") |
| `wordmark` | Space Grotesk | 1.125rem / 1 | 700 / −0.01em | Header "Text Mood DJ" |
| `track` | Inter | 1.0625rem / 1.35 | 600 | Track title (2-line clamp) |
| `input` | Inter | 1.125rem / 1.55 (≥16px avoids iOS zoom) | 400 | Composer text |
| `body` | Inter | 1rem / 1.55 | 400 | Copy |
| `small` | Inter | 0.875rem / 1.45 | 400–500 | Secondary, buttons (500) |
| `overline` | Inter | 0.75rem / 1 | 600 / +0.08em, uppercase | "DETECTED MOOD", "YOUR TRACK", meter labels |
| `meta` | Inter | 0.8125rem / 1.3 | 400, tabular-nums | Timestamps, counters, elapsed seconds |

Text never goes below 12 px. Body measure is at most 68ch. The single `<h1>` is the visually hidden page title "Text Mood DJ: turn how you feel into a track". The wordmark is not an `h1`; panel headings are `h2`.

---

## 4. Spacing, layout rhythm, radii, depth

- **Base unit 4 px.** Scale: `4, 8, 12, 16, 20, 24, 32, 40, 48, 64` (Tailwind defaults `1…16`).
- **Gutters:** 16 px (<640), 24 px (640–1023), 32 px (≥1024). Max content width 1200 px, centred.
- **Inside panels:** 16 px padding on mobile, 24 px on ≥640. Gap between stacked panels: 16 px mobile, 24 px desktop. **Panels never nest inside other padded panels.**
- **Vertical rhythm in the Deck:** overline → 8 → display → 4 → tagline → 16 → quote → 20 → meters → 24 → track.
- **Radii:** inputs and buttons 12 px (`md`), chips 999 px (pill), panels 16 px (`lg`), poster 12 px.
- **Borders:** panels use `1px solid var(--border)`, controls `1px solid var(--border-control)`. The active Deck uses `1px solid var(--accent-line)`.
- **Depth (three levels only):**
  - Flat for panels (surface step plus border).
  - Raised for the Deck: `box-shadow: 0 1px 0 rgba(255,255,255,.04) inset, 0 16px 40px -16px rgba(0,0,0,.7)`.
  - Lit for the Deck while playing: add `0 0 0 1px var(--accent), 0 0 40px -10px var(--accent)`.
- No glassmorphism or backdrop blur (cost and contrast), and no gradients on panels.

### 4.1 Page zones and grid

```
Mobile (<640)              Tablet (640–1023)          Desktop (≥1024, 12-col, 32px gutters, max 1200)
┌──────────────────┐       ┌────────────────────┐     ┌───────────────────────────────────────────────┐
│ Header 56        │       │ Header 64          │     │ Header 64: wordmark · server pill · How it works│
├──────────────────┤       ├────────────────────┤     ├──────────────────────┬────────────────────────┤
│ Composer         │       │ Composer           │     │ LEFT col-span-5      │ RIGHT col-span-7       │
│  label           │       │ Presets            │     │ (sticky top:88px)    │ Deck                   │
│  textarea        │       │ Status line        │     │  Composer            │  Readout · Profile(xl) │
│  count · CTA     │       │ Deck               │     │  Presets             │  Track (16:9 poster)   │
│ Presets (wrap)   │       │ History            │     │  Status line         │  Mood GIF (collapsed)  │
│ Status line      │       │ Footer             │     │  History             │                        │
│ Deck             │       └────────────────────┘     ├──────────────────────┴────────────────────────┤
│ History          │        max-width 720, centred    │ Footer (one line)                             │
│ Footer           │                                  └───────────────────────────────────────────────┘
└──────────────────┘
```

- **Above-the-fold targets.** At 375×812 idle: textarea top ≤140 px and CTA bottom ≤420 px. At 1440×900 after a result: composer, CTA, mood name, the "Heard" line and the track poster with Play button are all visible without scrolling. At 375×812, after the auto-scroll to the deck, the poster's Play disc is visible (the track renders before the profile card below `xl`).
- The left column is `position: sticky` only when its height fits the viewport (`max-height: calc(100dvh - 104px); overflow:auto` on the history list). Otherwise it is static.
- After success, if the Deck's top is below the viewport (mobile and tablet), `scrollIntoView({block:'start'})` it (smooth unless reduced motion) and move focus to the Deck heading (`tabIndex=-1`). On desktop, focus stays in the composer and the live region announces the result.
- No horizontal page scroll at any width ≥320. Long words and URLs use `overflow-wrap: anywhere` inside text blocks. The preset row wraps instead of scrolling.

---

## 5. Motion

| Token | Duration | Easing | Used for |
|---|---|---|---|
| fast | 120 ms | standard | Hover and press colour, chip press |
| base | 200 ms | standard | Button state, focus-adjacent changes, disclosure open |
| slow | 400 ms | standard (enter) / exit | Deck content enter (`opacity 0→1`, `translateY 8px→0`), skeleton → content |
| mood | 700 ms | standard | Accent, glow and soft-tint colour change |

Rules:
- Animate only `opacity`, `transform` and colours. No layout animation, no `transition: all`, no scale on hover (press uses `translateY(1px)`).
- Exactly one looping animation: the 5-bar equalizer in the busy CTA and status line (bars `scaleY` 0.3↔1, 900 ms, staggered).
- Under `prefers-reduced-motion: reduce`: the equalizer is static, enter animations are instant, colour swaps instantly, scroll is instant, and the meme GIF stays collapsed (it is collapsed by default anyway).
- Do not animate the result in until the data is ready; the skeleton is static, with no shimmer.

---

## 6. Components

All interactive elements share: `min-height: 44px` (and `min-width: 44px` for icon buttons) on `(pointer: coarse)`, 40 px allowed on fine pointers. Focus uses `outline: 2px solid var(--focus); outline-offset: 2px` on `:focus-visible`. Disabled-looking states use `aria-disabled="true"`, opacity .55 and stay focusable unless they are truly inert. A control that still does something when pressed (the CTA on an empty field) is **never** dimmed: it must keep ≥4.5:1 text contrast.

### 6.1 Header
- Contents: wordmark "Text Mood DJ" with a small decorative waveform glyph (inline SVG, `aria-hidden`) · server pill · "How it works" ghost button that opens a `<details>`-style disclosure below the header.
- **Server pill** (`role="status"`, polite, announced only on change):
  - `connecting`: grey lamp, "Connecting…".
  - `waking`: amber lamp pulsing (static under reduced motion), "Waking up".
  - `online`: `--ok` lamp, "Online".
  - `offline`: `--danger` lamp, "Offline".
  - The analyze request's 4 s waking timer **always** sets `waking`, even if the pill said "Online" (the free server may have fallen asleep since the tab opened). Success sets it back to `online`.
  - When the tab becomes visible after ≥10 min hidden, the warm-up ping runs again (not while a request is in flight; an analyze result always wins over a ping).
  - On mobile the pill shows the lamp plus a one-word label.
- "How it works" text, shown verbatim: "Your text is matched against mood keywords on our server (a simple rule-based detector), which picks one of 8 moods and a YouTube track for it. The deck highlights the word that triggered the mood. Detection is keyword-based; there is no real confidence score. Mood profiles show the typical sound of each mood, not something measured from your text. Your history is stored per device."

### 6.2 Composer
- `<form>` containing:
  - `<label for="mood-text" class="title">How are you feeling?</label>`
  - `<textarea id="mood-text" aria-describedby="mood-hint mood-count mood-error">`, `rows=4` on mobile and `5` on desktop, auto-grow up to 10 rows, `maxLength=1000`, `enterKeyHint="send"`.
- Placeholder: "Describe your mood, paste lyrics, or write a few lines about your day…"
- Helper row under the field, `flex justify-between`:
  - Left: `#mood-hint`, "Ctrl + Enter to analyze" (⌘ on Mac via `navigator.userAgentData?.platform ?? navigator.platform`, hidden on `(pointer: coarse)`).
  - Right: `#mood-count`, `123 / 1000` in `meta`, `aria-live="off"`. At ≥900 it turns `--accent-text` and becomes `aria-live="polite"` once.
- States:

| State | Visual | Behaviour |
|---|---|---|
| default | `s2` fill, `control` border | — |
| hover | border `--text-subtle` | — |
| focus-visible | focus ring + border `--accent` | — |
| busy | stays editable, no dim | Submit is blocked while in flight; edits are allowed for the next run |
| invalid (empty submit) | border `--danger`, `#mood-error` "Type a few words first." with an icon | `aria-invalid="true"`; cleared on input |
| over soft limit (≥900) | counter in accent | Hard stop at 1000 |

- Submit: Enter inserts a newline. Ctrl/⌘+Enter submits. Text is trimmed before sending, as today.

### 6.3 Primary CTA ("Analyze mood")
- Full width on mobile; auto width (min 180 px) on ≥640, aligned right in the helper row. Height 48 px, radius 12, `bg-accent text-on-accent`, Inter 600 16 px. The accent changes with the mood, and contrast is ≥6.3:1 for every mood.
- States:

| State | Label | Notes |
|---|---|---|
| default | "Analyze mood" (no trailing keycap glyph; the shortcut hint sits above the button) | — |
| hover | brightness 1.06 | — |
| active | translateY(1px) | — |
| focus-visible | ring | — |
| empty | Label unchanged, **full strength** (no dimming, no `aria-disabled`) | Pressing it shows the composer's invalid state ("Type a few words first.") and focuses the textarea |
| busy (<4 s) | "Analyzing…" + equalizer | `aria-disabled="true"`. The visible label carries the state; no `aria-busy` on a button. |
| waking (≥4 s) | "Waking up the DJ…" + equalizer | — |
| after success, text unchanged | "Analyze again", **ghost style** (`btn-ghost`, 48 px) | The deck's "Play here" is now the next step, so the CTA stops competing with it |
| after success, text edited | "Analyze mood", primary again | — |

### 6.4 Preset chips
- Heading: overline "Try an example". The chips sit in a `<ul>` with wrapping flex and an 8 px gap. Each chip is a `<button>` with a 10 px mood-colour dot (`aria-hidden`) and short text.
- `aria-label="Try example: ‹full text›"`. Click fills the composer and submits. While busy, chips are `aria-disabled`.
- **Draft safety.** If the composer holds the user's own unsent text (non-empty, not the current result's text, not text a chip or history row put there), it is saved before a chip, history row or "Spin another" replaces it. A line "Your own text was replaced. **Restore your text**" (`btn-text`) appears under the status line; it restores the text and focuses the textarea. It clears on the next manual edit or submit.
- Visual: pill, `s3` fill, `control` border, `text-muted`. Hover: `accent-soft` fill of **that chip's** mood plus that mood's `accent-text`. Focus: ring. Pressed: translateY(1px). Height 36 px (fine pointer) or 44 px (coarse).
- **Verified preset texts**, each run through `backend/mood_simple.analyze_emotion` and returning the intended label:

| Chip label | Text sent | Backend label |
|---|---|---|
| Sunny morning | "Sunny morning, coffee in hand, feeling great" | joy |
| First date | "First date tonight and I have a huge crush" | love |
| Rainy night | "Rainy night, missing someone, feeling blue" | sadness |
| Traffic jam | "Stuck in traffic and absolutely furious" | anger |
| Exam nerves | "Nervous before my exam tomorrow" | fear |
| Plot twist | "Plot twist: I did not see that coming" | surprise |
| Leftovers | "That leftover smell is gross" | disgust |
| Just Tuesday | "Just a regular Tuesday afternoon" | neutral |

On mobile show the first 6 and add "More" as a toggle (`aria-expanded`). On ≥640 show all 8.

### 6.5 Status line (live region)
- One element directly under the composer: `<p role="status" aria-live="polite" aria-atomic="true">`. The error panel is a separate `role="alert"` element.
- Messages (announced only when the phase changes):

| Phase | Text |
|---|---|
| idle | "" (visually shows `text-subtle` "Tip: press / to jump here", hidden from AT) |
| analyzing | "Reading your words…" |
| waking (4 s) | "Waking up the DJ. The free server naps when idle, so this can take up to a minute." |
| success | Announced (sr-only): "Mood: Sadness. Track ready: ‹title›." Visible (aria-hidden): "✓ Sadness · track ready" plus, below `lg`, a "See result ↓" link that scrolls to the deck and focuses its heading. On `lg` the deck sits beside the composer, so the link is hidden. |
| no track | Announced: "Mood: Fear. No track found this time." Visible: "✓ Fear · no track this time" |

- No percentage or band word is ever announced (see §1.3).

- The elapsed counter "· 12 s" is `aria-hidden`, `tabular-nums` and updates every second during waking.

### 6.6 Error panel
- `role="alert"`, `danger-soft` fill, 1 px `--danger` border at 40 %, icon plus title plus body plus actions. It appears in the status line's place and the previous result stays visible.

| Kind (from axios error) | Title | Body |
|---|---|---|
| no response / network / CORS | "Can't reach the DJ" | "Check your connection, then retry. The server may still be starting." |
| timeout (90 s, client) | "The DJ is taking too long" | "The server didn't answer in 90 seconds. Retry usually works once it's awake." |
| 400 | "Nothing to analyze" | `detail` from the response, or "Type a few words first." Focus the textarea. |
| 5xx | "The DJ tripped over a cable" | "Server error (‹status›). Retry in a moment." |

- When a previous result is still on screen, the body ends with "Your last result is still shown." (the deck relabels it "Last result", §6.7).
- Actions: **Retry** (primary-outline, resends `lastText`) and **Dismiss** (ghost). Esc dismisses when focus is not inside a dialog. Focus goes to Retry only if focus was on the CTA when the error arrived; otherwise focus is left alone.

### 6.7 Deck: mood readout
Content order (`<section aria-labelledby="deck-title">`). DOM order = reading order below `xl`: **readout → track → profile → GIF**, so the track (the payoff) is never pushed below the fold by secondary metadata. On `xl` a 2-column grid (`minmax(0,1fr) minmax(0,17rem)`) places readout and profile side by side in row 1, the track full width in row 2 and the GIF in row 3 (explicit grid placement, no `order`).
1. Overline "DETECTED MOOD" ("LAST RESULT" when stale, "NOW PLAYING FOR" while playing), then `<h2 id="deck-title" class="display text-accent-fg">Sadness</h2>`. A decorative emoji sits beside it at 0.6em, `aria-hidden`.
2. Tagline (`text-muted`), e.g. "Slow and reflective."
3. **Source quote**: "From your words:" plus `<q>` of the analyzed text (2-line clamp, `text-muted`, full text in `title`). The keyword that triggered the mood is wrapped in `<mark class="rounded bg-accent-soft px-0.5 text-accent-fg">`.
4. **Why this mood** (replaces the old "Match score"; the backend confidence is random, §1.3): a `tag` "Keyword match" plus 'Heard "happy"'. When the keyword is a substring of a longer word it says so ('Heard "close" in "closet"'), which also explains odd picks. Neutral shows "**No mood keywords found.** Try describing how you feel."
   - Source: `src/lib/keywords.ts`, a mirror of `backend/mood_simple.py` (same lists, same if/elif order, same lowercase substring test, same excitement/confidence/gratitude/calm → joy mapping). Within the winning rule it reports the earliest keyword in the text. **Guard:** the highlight and "Heard" line render only when the mirror's mood equals `normalizeMood(result.emotion)`; otherwise only "Keyword match" shows, so backend drift fails silently. Keep the lists in sync when the backend changes.
5. Link-style button "Not quite right? Rephrase or try an example", directly under line 4 in the readout column; focuses the composer.
6. **Mood profile** (separate card): overline "TYPICAL SOUND" plus a `meta` note "Profile per mood, not measured from your text". Three **segmented LED meters** (10 segments, 4 px gap, 12 px tall):
   - Each is `role="meter"` with `aria-valuetext` such as "Energy: low, 2 of 10".
   - Lit segments use `--accent`. Unlit segments use `--led-off` (`#2A303C`) with a 1 px inset `--border-control` outline (3.5:1 on s1), so "2 of 10" reads as a mostly empty meter.
   - The value word prints beside each meter.
7. **Vibe tags**: up to 3 small pills (`accent-soft` / `accent-text`); they fit one row in the 17rem column.

Mood metadata (`src/lib/moods.ts`). Tags mirror the search terms the backend uses for each mood in `auth_youtube.py`, so they describe how the track was picked:

| Mood | Tagline | Energy | Tempo feel | Brightness | Tags | Emoji |
|---|---|---|---|---|---|---|
| joy | Bright and upbeat | 8 High | 7 Upbeat | 9 Bright | upbeat · feel-good · celebration | ☀️ |
| love | Warm and tender | 4 Medium | 4 Relaxed | 8 Bright | romantic · soulful · ballads | 💗 |
| sadness | Slow and reflective | 2 Low | 2 Slow | 2 Dark | melancholy · emotional · slowed | 🌧️ |
| anger | Loud and driving | 9 High | 8 Driving | 2 Dark | rock · metal · intense | 🔥 |
| fear | Dark and tense | 5 Medium | 4 Relaxed | 2 Dark | dark ambient · atmospheric · suspense | 🌫️ |
| surprise | Bright and unexpected | 8 High | 7 Upbeat | 7 Bright | electronic · uplifting · exciting | ✨ |
| disgust | Gritty and raw | 7 High | 6 Mid | 2 Dark | alternative · grunge · rock | 🌀 |
| neutral | Even and easygoing | 4 Medium | 4 Relaxed | 5 Mixed | lo-fi · chill · ambient | 🎧 |

Words: Energy 1–3 Low, 4–6 Medium, 7–10 High. Tempo 1–3 Slow, 4 Relaxed, 5–6 Mid, 7 Upbeat, 8–10 Driving. Brightness 1–3 Dark, 4–6 Mixed, 7–10 Bright. Label normalisation: `happy→joy, sad→sadness, angry→anger, scared→fear`; anything else maps to `neutral`.

Deck states:

| State | Visual |
|---|---|
| idle | Overline "YOUR TRACK WILL APPEAR HERE" and a 3-step explainer: ① Write how you feel ② We read the mood ③ Press play. Below it a swatch row of the 8 moods (dot + name) hinting at the reactive palette. Brand (idle) accent, no meters. |
| first load (no previous result, analyzing) | Static skeleton: display bar and a 16:9 block with a **visible centred caption**: equalizer + "Reading your words…", after 4 s "Waking up the DJ…" + "12 s · free server, up to a minute". The caption is `aria-hidden`; the status line stays the only live region. |
| re-analyzing | Previous content at opacity .55, `aria-busy="true"`, pointer events off, plus an undimmed `aria-hidden` pill (top-right on ≥640, in flow on mobile): "Updating…" or "Waking up the DJ… 12 s" |
| stale (failed request, or composer text edited away from the result's text) | Overline "LAST RESULT"; readout and profile at opacity .8; the player stays at full opacity |
| success | Content enters (slow), accent transitions (mood) |
| playing | "Lit" depth, overline changes to "NOW PLAYING FOR" |

### 6.8 Deck: track
- Overline "YOUR TRACK".
- **Poster facade:** `<div class="relative aspect-video rounded-md overflow-hidden bg-s3">` containing `<img src={hq} alt="" loading="lazy" decoding="async" width="480" height="270" class="object-cover w-full h-full">`. `hq = https://i.ytimg.com/vi/{video_id}/hqdefault.jpg` when `video_id` exists, otherwise `thumbnail`. A gradient scrim sits at the bottom 40 %.
- **Play controls.** The explicit primary button **"▶ Play here"** is the first item in the action row (full width on mobile), `aria-label="Play here: ‹title› by ‹artist›"` (starts with the visible text, WCAG 2.5.3). It is hidden once playing. The poster also has a centred 64 px disc (56 px on mobile, `bg-accent text-on-accent`, `ring-4 ring-black/40` so it separates from text baked into thumbnails); that overlay is a pointer shortcut only (`tabIndex=-1`, `aria-hidden`), so keyboard and screen-reader users meet one Play control.
  - On click, replace the facade with `<iframe src="https://www.youtube-nocookie.com/embed/{video_id}?autoplay=1&rel=0&modestbranding=1" title="YouTube player: ‹title›" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen loading="lazy" class="w-full aspect-video">` and focus the iframe.
  - Use `embed_url` if `video_id` is missing but `embed_url` exists.
- Title: `track` style with a 2-line clamp, then artist in `text-muted`. Both are run through `decodeEntities()` (DOMParser, no `innerHTML`).
- Actions row (Play here first, then a 2-up grid of links on mobile; inline on desktop), ghost links 44 px:
  - "YouTube ↗" (`youtube_url`) and "YouTube Music ↗" (`youtube_music_url`), each with visually hidden " (opens in new tab)" and `rel="noopener noreferrer"`.
  - When `youtube_url` contains `/results?` or `search?q=`, the label becomes **"Search on YouTube ↗"**.
  - Tertiary text button **"Spin another"** re-runs the same text (the backend picks randomly, so a new track usually comes back). Helper `meta` text: "adds to history".
- States:

| State | Visual |
|---|---|
| poster | Default facade |
| poster hover | Play disc scales 1.04; the scale is skipped under reduced motion |
| loading iframe | Poster stays underneath, spinner-free |
| playing | iframe shown |
| no embed (fallback track) | Poster or mood placeholder (an `accent-soft` block with a large waveform glyph), no Play button, primary "Search on YouTube ↗" |
| thumbnail error | `onError` swaps to the placeholder |
| no track (`track === null`) | "No track this time" + Spin another |

- Switching to a new result unmounts the iframe, which stops playback.

### 6.9 Mood GIF (optional, de-emphasised)
- `<button aria-expanded aria-controls="mood-gif">Show mood GIF</button>` (ghost, small) below the track. Hidden entirely when `meme_url` is null.
- When opened, render `<img src={meme_url} alt="Reaction GIF for ‹mood› from GIPHY" loading="lazy" decoding="async" class="max-h-[280px] w-auto mx-auto rounded-md">` plus a `meta` line "via GIPHY". It closes automatically on a new result. It is never opened automatically, which matters most under reduced motion.

### 6.10 History ("Recent moods")
- `<section aria-labelledby="hist-title">` with `<h2 id="hist-title" class="title">Recent moods</h2>` and the count in `meta`. The list is `<ol>`, newest first, at most 10 items.
- Row is `<button class="w-full text-left grid grid-cols-[auto,1fr] gap-x-12px …">`:
  - Mood dot (10 px, that mood's accent), mood label (`text-sm 600`, that mood's `accent-text` on `s1`).
  - `<time datetime=ISO title="1 Dec, 23:57">2 min ago</time>` (`meta`, `text-subtle`).
  - Second line: the text, 2-line clamp, `text-muted`.
  - `aria-label="Re-run: ‹text›, was ‹mood›, ‹relative time›"`.
- Behaviour: click fills the composer and submits. The row whose text equals the current result gets `aria-current="true"` and an accent left bar of 3 px.
- Timestamps: `parseServerTime(s) = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z')`. Relative time uses `Intl.RelativeTimeFormat` and refreshes every 60 s.
- States:

| State | Visual |
|---|---|
| loading | 3 static skeleton rows |
| empty | "Your last 10 moods will show up here. Try an example above." |
| error | "Couldn't load history" + Retry (does not block the rest of the app) |
| hover / focus / pressed | `s3` fill / ring / translateY(1px) |

- Mobile: full width, rows 56+ px tall. Desktop: inside the sticky left column with `overflow:auto`.

### 6.11 Footer
One line in `meta` `text-subtle` on `bg` (no glow there): "Sessions are stored per device · Tracks via YouTube · GIFs via GIPHY · Built by Aryan Aligeti" plus a GitHub link (optional).

### 6.12 Document head (`index.html`)
- `<title>Text Mood DJ: turn your mood into music</title>`, `meta description`, `<meta name="theme-color" content="#0B0D12">`, `<meta name="color-scheme" content="dark">`.
- Open Graph title, description and image (a static 1200×630 PNG in `public/og.png`), and an SVG favicon of the waveform mark.

---

## 7. Keyboard shortcuts

| Keys | Where | Action |
|---|---|---|
| Ctrl+Enter / ⌘+Enter | In composer | Submit (same as CTA) |
| `/` | Anywhere except text inputs, textareas, contenteditable and the iframe | Focus composer, caret at end (`preventDefault`) |
| Esc | Anywhere | Dismiss the error panel if shown; otherwise collapse an open "How it works" or GIF disclosure. Esc never clears the composer text. |
| Enter / Space | On focused controls | Native button behaviour (chips, history rows, Play, disclosures) |
| Tab order | — | Skip link "Skip to composer" → header controls → composer → CTA → presets → status/error actions → Deck (Play, links, Spin another, GIF toggle) → history rows → footer |

- A global Space shortcut for play/pause is **not** bound. Space already scrolls the page and activates focused buttons, and the YouTube iframe handles Space and K itself once focused. A possible extension is the YouTube IFrame API (`enablejsapi=1`, `postMessage`) with a `P` shortcut.
- Shortcuts are listed in the "How it works" disclosure and hinted in the composer helper row.
- Implementation: one `keydown` listener on `window` in `useHotkeys`, ignoring events with `e.isComposing`, events from editable targets (except Ctrl/⌘+Enter inside the composer) and repeats.

---

## 8. Implementation plan

### 8.1 Files

```
frontend/
  index.html                      # title/meta/OG/theme-color, SVG favicon
  public/favicon.svg, og.png
  tailwind.config.js              # token mapping (§2.4); remove old animation keys
  src/
    main.tsx                      # import fonts + styles/index.css; drop console monkey-patching
    styles/
      tokens.css                  # §2.3 (@property, base + 8 mood blocks, reduced motion)
      index.css                   # @tailwind layers, base (body, focus-visible, .sr-only, .ambient, line-clamp)
    api.ts                        # UNCHANGED contract; optional: memoise in-flight ensureSession promise
    lib/
      moods.ts                    # MoodKey union, PageMood (= MoodKey | "idle"), MOODS meta (§6.7 table), normalizeMood()
      keywords.ts                 # detectKeyword(): client mirror of backend/mood_simple.py, explanation only (§6.7)
      messages.ts                 # successMessage() (announced) + successShort() (visible), no %
      presets.ts                  # §6.4 verified presets
      text.ts                     # decodeEntities(), isSearchUrl()
      time.ts                     # parseServerTime(), formatRelative()
      errors.ts                   # classifyError(err) -> {kind,title,body,status?}
      platform.ts                 # isMac(), isCoarsePointer()
    hooks/
      useMoodDj.ts                # reducer/state machine (below) + history loading + timers
      useHotkeys.ts               # §7
      useMediaQuery.ts            # usePrefersReducedMotion()
      useElapsed.ts               # useElapsedSeconds(since): status line + deck busy caption
    components/
      AppHeader.tsx  ServerPill.tsx  HowItWorks.tsx
      Composer.tsx   AnalyzeButton.tsx  PresetChips.tsx
      StatusLine.tsx  ErrorPanel.tsx
      Deck.tsx (IdleDeck, SkeletonDeck, BusyCaption, readout + "why" line)  Meters.tsx (ProfileMeter)
      TrackDeck.tsx  YouTubeFacade.tsx  MoodGif.tsx
      HistoryPanel.tsx  Equalizer.tsx  Skeleton.tsx
    App.tsx                       # layout zones (§4.1), data-mood on <html>, wires hook -> components
  # delete: src/App.css, src/index.css (old), src/styles.css, src/tailwind-helpers.css,
  #         src/assets/react.svg, src/types/global.d.ts, src/utils/emotionThemes.ts,
  #         src/components/MoodInput.tsx, ResultCard.tsx, HistoryList.tsx (replaced)
```

Dependencies to add: `@fontsource-variable/inter`, `@fontsource-variable/space-grotesk`. Nothing else: no icon library (inline SVGs) and no animation library.

### 8.2 `useMoodDj` state machine

```ts
type Phase = 'idle' | 'analyzing' | 'waking' | 'success' | 'error';
type State = {
  phase: Phase;
  lastText: string | null;
  result: AnalyzeRes | null;      // kept during analyzing/waking/error
  error: UiError | null;
  startedAt: number | null;       // for elapsed seconds
  server: 'connecting' | 'waking' | 'online' | 'offline';
  history: { status: 'loading' | 'ready' | 'error'; items: HistoryItem[] };
};
// analyze(text):
//   reqId++ ; phase=analyzing ; startedAt=now ; error=null
//   t4  = setTimeout(() => phase==='analyzing' && phase='waking', 4000)   // also server='waking', unconditionally
//   race(api.analyze(text), timeout(90000))
//   on resolve (if reqId current): phase=success, result=data, server='online', then refreshHistory()
//   on reject  (if reqId current): phase=error, error=classifyError(e), server = network ? 'offline' : server
//   finally clear timers
// mount: ping() as warm-up -> server online/waking(after 4 s)/offline; history ready/error
// visibilitychange: visible again after >=10 min hidden and not busy -> ping() again (ignored if an analyze starts meanwhile)
```

- Submit is ignored while `phase` is `analyzing` or `waking`.
- `document.documentElement.dataset.mood` follows `result?.emotion` (normalised), defaulting to `idle` before the first result.
- `App` derives `stale = !!result && (phase === 'error' || (text.trim() !== '' && text.trim() !== resultText))` and passes it, with `phase` and `startedAt`, to the Deck.

### 8.3 Order of work (each step ships on its own)

1. Tokens, fonts, base CSS, dead-file removal, `index.html` meta.
2. `useMoodDj` with error, cold start, timeout and retry, plus StatusLine, ErrorPanel and ServerPill.
3. Composer, CTA, presets and hotkeys.
4. Deck: readout (keyword highlight and profile meters), TrackDeck with the YouTube facade, entity decoding and the no-embed state, and MoodGif.
5. HistoryPanel (UTC fix, re-run, states).
6. Layout zones, responsive pass, reduced-motion pass.

### 8.4 Acceptance checks (QA script)

- `npm run build` (tsc and vite) and `npm run lint` are clean.
- Puppeteer against `vite preview --port 5173` with `VITE_API_BASE=https://text-mooddj.onrender.com` at 375×812, 768×1024, 1440×900 and 1920×1080:
  - `scrollWidth === clientWidth` at every width.
  - Every `button, a, [role=button]` measures ≥44×44 on the 375 run with touch emulation.
  - The textarea has an accessible name.
  - Exactly one `role=status`.
  - Focus is visible (screenshot after Tab).
  - Ctrl+Enter submits, `/` focuses the composer, and Esc dismisses the error.
- Request interception covers four cases:
  - Delay `/api/analyze` by 8 s: "Waking up the DJ" appears after about 4 s and the previous result stays visible.
  - Abort the request: the network error panel appears and Retry works.
  - Return 500: the server error panel appears.
  - Return a track with no `embed_url` and a search URL: the result shows "Search on YouTube" and no Play button.
  - Delay `/api/analyze` by 8 s with no previous result: the deck skeleton shows the visible "Waking up the DJ…" caption with seconds.
- Re-running the same text twice shows the same readout (no number that changes between runs).
- Typing over a draft, then clicking a preset, shows "Restore your text", which brings the draft back.
- Each preset chip produces its intended mood label (8 runs).
- History times match local time, and clicking a row re-runs it.
- An entity-encoded title renders as `&`.
- With `emulateMediaFeatures([{name:'prefers-reduced-motion', value:'reduce'}])`, no running CSS animations are reported by `document.getAnimations()` beyond zero-length ones.
- Contrast spot check: the computed colours of the mood name, chips and CTA match the §2.2 tokens.

---

## 9. Milestone 2: mood engine, live mix and telemetry

M2 replaces the legacy keyword call with the app's own API (Vercel functions in `frontend/api`, contract in `frontend/shared/schema.ts`). Principle §1.3 still holds: everything shown is either measured from the text or labelled as derived.

### 9.1 Data
- `POST /api/analyze-mood` returns mood, valence, energy, tempo, key, genre tags, synth preset, a short reasoning summary, `engine` (`groq-llm` or `heuristic`), `latency_ms`, `cached`, and `signals` (keywords, negations, intensity). The client parses every response with the same zod schema the server validates with.
- The YouTube track comes from the legacy server (server-to-server, seeded by mood, so the user's words never reach it). When it is asleep the analysis returns `track_status: "pending"` and the client polls `GET /api/track?mood=` for up to 75 s.
- History is local (`localStorage`, last 10, re-running a text moves it to the top).

### 9.2 Typography addition
- **JetBrains Mono Variable** (`@fontsource-variable/jetbrains-mono`) for metrics only: `.metric` (tabular, slashed zero) and `.badge`. Tailwind `font-mono`.

### 9.3 Motion addition
- `--ease-spring: cubic-bezier(.34,1.56,.64,1)`, `--dur-spring: 420ms` for hardware controls settling (knob cap and arc, fader, telemetry meters). Transitions are off while dragging and under reduced motion (global rule).
- The visualizer canvas animates only while the mix plays, the tab is visible and reduced motion is off; otherwise it shows a flat line and a caption.

### 9.4 Components
| Component | Notes |
|---|---|
| Readout | Mood name, the user's text with every engine keyword wrapped in `<mark>` (whole-word, case-insensitive, `shared/highlight.ts`), "Why:" reasoning summary. |
| Live mix (`SynthDeck`) | 64 px pill Play/Stop (label changes, no `aria-pressed`), visualizer, Volume fader, Tone and Drive knobs, Tempo slider with ±2 BPM buttons and "Reset to N". All controls are `role="slider"` with `aria-valuenow`/`aria-valuetext`, arrows, PageUp/PageDown, Home/End, ≥44 px targets. Starting the mix stops the YouTube player and vice versa. |
| Mood telemetry | Bipolar valence meter (fills left or right from a centre tick), energy meter, Tempo/Key/Preset tiles, genre tags, engine badge (accent tint for Groq LLM, neutral for Heuristic), latency, cached/fresh, negations, intensity. Meters are `role="meter"`. |
| Matching track | M1 facade plus `loading` / `waking` (elapsed seconds, "the live mix already works") / `error` (Try again) states. "Spin another" fetches a new pick for the same mood without re-analyzing. |

Deck order below `xl`: readout → live mix → track → telemetry → GIF. On `xl`: readout | telemetry, then live mix, track and GIF full width.

## 10. Milestone 3: sharing, recent mixes and staged telemetry

M3 adds persistence and sharing on top of M2 (API: [`BACKEND_API.md`](./BACKEND_API.md)). No new colours: every new
surface uses the existing tokens, mood accents (`--accent*`, or the per-element `[data-mood-scope]` `--m*` set) and
easings. Colour names, taglines and hex values that the server needs (mix page `theme-color`, OG card) live in
`frontend/shared/moodTheme.ts` and must stay equal to §2.2.

### 10.1 Components

| Component | Notes |
|---|---|
| Stage trail (`StageTrail`) | Pills for the server-sent stages: Received → Lexicon/LLM reading or Cache hit → Validated → Track → Done. States `pending` (LED off), `active` (accent-soft fill, pulsing LED; no pulse under reduced motion), `done` (accent LED). Shown in the busy caption while analysing and, with ms timings, in the telemetry panel ("Pipeline · time since request"). `aria-hidden`: the status line stays the single live region. |
| Share bar (`ShareBar`) | Under the readout: **Share mix** (ghost button, "Creating link…" while posting), **Export JSON**, and a checkbox "Include my words in the link" (remembered per device; hidden when there is no text). Touch devices open the native share sheet; elsewhere the link is copied and a toast confirms. |
| Toast (`Toast`) | Bottom centre, max 28 rem, up to three, `surface-3` with an accent (success) or danger (error) hairline. One persistent `role="status"` region, so additions are announced; never takes focus; pauses while hovered or focused; 4.5 s (8 s for errors); an optional link action ("Open the mix page"). |
| Shared-mix banner (`SharedBanner`) | Full width above the grid on `/mix/:id`. Eyebrow "Shared mix", one sentence ("Someone shared a joy mix with you."), meta (made … ago, plays, "words kept private"), actions **Remix** (primary: the shared words go into the composer, URL returns to `/`), **Hear it ↓** below `lg` (scrolls to the deck), and **Start fresh**. Loading and broken-link (`role="alert"`) variants use the same frame. Accent-soft gradient on `surface-1`, `accent-line` border. |
| Recent mixes drawer (`MixesDrawer`) | Header button "Mixes" with a count badge (icon only below `sm`). Native modal `<dialog>`: focus moves in and returns, Esc and backdrop click close, the page is inert. Right-side panel (26 rem) on `sm+`, bottom sheet with a handle on phones (max 85 dvh, safe-area padding). Rows: mood dot + label, `BPM · key` in mono, quoted snippet, "You shared / Opened · time"; per-row Copy link and Remove (44 px). "Clear list" asks for confirmation inline. |

### 10.2 Behaviour

- A streamed analysis renders at `validated`; the track fills in when `track` / `done` arrives (or by polling, as in M2).
- Opening `/mix/:id` paints in the mix's mood immediately (the server sets `<html data-mood>`), restores telemetry,
  synth tempo and knobs and the track, and does not scroll or move focus. The quote caption reads "From the shared
  text"; telemetry shows "from a shared mix" instead of latency. A new analysis or Remix leaves shared mode.
- Esc closes the drawer first (native dialog), then errors, the GIF and the How-it-works panel.
