# Text Mood DJ — UI Audit

Audit of the live app at https://text-mood-dj.vercel.app (frontend `frontend/src`, backend `backend/app.py` + `backend/mood_simple.py`), captured 2026-12-01 with headless Chrome at desktop 1440×900 and mobile 375×812 (DPR 2). Screenshots and the capture log are in the QA scratch folder `tmd0/` (`desktop_01_idle_view.png` … `mobile_07_history_view.png`, `capture_log.txt`).

The companion spec, [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md), turns every fix below into tokens, component states and an implementation plan.

---

## 0. What the app actually is (constraints the UI must respect)

| Fact | Source | UI consequence |
|---|---|---|
| The live backend detects mood with **keyword rules** (`mood_simple.py`), not a model. The 8 possible labels are `joy, love, sadness, anger, fear, surprise, disgust, neutral`. | `app.py` imports `mood_simple` | The frontend's 20 themes (`happy`, `calm`, `nostalgic`, …) can never appear. Trim to 8 and fall back to neutral. The footer says "Powered by AI emotion detection", which is not accurate for the live build. |
| `confidence` is `random.uniform(lo, hi)` inside a fixed band for each rule branch (for example joy 0.80–0.95, neutral 0.60–0.80). | `mood_simple.py` | "88.6% confident" is false precision, and the number changes on every re-run of the same text. Do not show it at all: explain the result with the keyword that triggered it instead (revised; see DESIGN_SYSTEM §1.3 and §6.7). |
| Matching is plain substring search, so words get misread. | Verified locally | "The meeting got **moved** again and I am honestly fed up" → **joy** ("moved" is on the gratitude list). "**Down**loading files" → **sadness**. "calm and peaceful, windows **down**" → **sadness**. The UI needs a graceful "not quite right?" path. Fixing the matcher is a backend task and out of scope here. |
| There is no audio synthesis. "Playback" means the YouTube video the backend recommends. Fallback tracks (used when YouTube/playlist lookups fail) have **no `embed_url`**, their `youtube_url` is a *search* URL, and their thumbnail may be an SVG data URI. | `auth_youtube.py`, `custom_playlists.py` | The track deck needs a no-embed state and an honest "Search on YouTube" label. |
| YouTube titles arrive HTML-escaped. | Live capture | "Fun **&amp;amp;** Energetic Celebration Track!" is rendered verbatim (see `desktop_03_joy_result_full.png`). |
| `created_at` is `datetime.utcnow().isoformat()` with **no `Z`**. | `storage.py` | `new Date()` reads it as local time. At 23:57 IST the history showed "06:27 PM", 5 h 30 min off. |
| The backend runs on the Render free tier, sleeps when idle, and takes 30–60 s to cold start. | Brief | During a cold start the current UI shows the same "Analyzing…" line for up to a minute and has no timeout. |
| `GET /api/history` returns at most 10 items, newest first. | `app.py` | The history panel holds up to 10 rows. No paging is needed. |

---

## 1. Ranked findings

Severity: **P0** breaks trust or function, or blocks keyboard and screen-reader users. **P1** is a major usability or visual-quality problem. **P2** is polish, performance or hygiene.

### P0-1 · Failures are silent and the result is wiped first
- **Evidence:** `App.runAnalyze` calls `setRes(null)`, then `try { … } finally { setLoading(false) }` with **no `catch`**. Any network error, CORS failure, 5xx or Render 502 during a cold start leaves the user with an empty page, and the old result is already gone. The initial `history()` in `useEffect` also has no catch, so the rejection goes unhandled. axios has no timeout, so a hung request spins forever.
- **Fix:** Drive the UI from an explicit request state machine: `idle → analyzing → waking (≥4 s) → success | error`. Keep the previous result on screen, dimmed and `aria-busy`, until the new one arrives. Add a 90 s client timeout using `Promise.race` in the hook, so `api.ts` is unchanged. Show an `role="alert"` error panel with a plain-language cause, a **Retry** button that resends the last text, and dismissal with Esc. History load errors stay inside the history panel and are never fatal. Ignore stale responses with a request id.

### P0-2 · Cold start looks like a frozen app
- **Evidence:** The only feedback is "Analyzing your emotions and finding the perfect vibe..." with a spinning emoji (`desktop_03_joy_loading.png`). Nothing distinguishes a 1 s request from a 60 s wake-up, and nothing explains the wait. The first page load also fires `GET /session` and `/history` with no indicator at all.
- **Fix:** Make the status line phase-aware. 0–4 s: "Reading your words…". After 4 s: "**Waking up the DJ…** The free server naps when idle, so the first request can take up to a minute," plus an elapsed-seconds counter that is `aria-hidden`; announce only the phase changes. After 90 s: an error with Retry. The `history()` call on mount doubles as a warm-up ping. Reflect it in a small header pill: "Server: waking… / online / offline".

### P0-3 · The mood readout overstates what was measured
- **Evidence:** `88.6% confident` comes from a random number in a band. The header claims "Balanced and calm vibes detected ✨" in the **idle** state, before anything has been analyzed (`desktop_01_idle_view.png`). The footer claims "AI emotion detection". Misfires like "fed up" → Joy are shown with the same certainty.
- **Fix:** Show **rounded %** plus a band word: ≥85 "Strong match", 70–84 "Likely", <70 "Best guess". Neutral carries the hint "No strong mood words found. Try describing how you feel." Quote the user's own text in the readout ("From your words: …") so cause and effect are visible. Any energy, tempo or brightness meters are labelled **"Typical sound for this mood. Not measured from your text."** Add a small "How it works" disclosure that names the keyword detector. Remove the idle "vibes detected" claim. Under the readout, add a "Not quite right? Rephrase or try an example" link that focuses the composer.

### P0-4 · Mood themes fail contrast badly
Measured WCAG ratios for colour pairs in the current themes (text needs 4.5:1, large text and UI parts need 3:1):

| Pair (current) | Ratio |
|---|---|
| Joy accent `#FF6347` on page gradient `#FFA500` ("Perfect Music Match", "Mood Meme") | **1.49** |
| Fear text `#2F2F2F` on `#483D8B` (header and subtitle in Fear theme) | **1.48** |
| Joy accent `#FF6347` on `#FFD700` (mood name "Joy") | **2.10** |
| Neutral text `#2F4F4F` on `#708090` (idle header copy) | **2.20** |
| Disgust text `#2F4F2F` on `#6B8E23` | **2.42** |
| Confidence pill `#FFF8DC` on `#FF6347` | **2.77** |
| White on `#FF6600` ("Open in YouTube Music") | **2.94** |
| Joy body text `#8B4513` on `#FFA500` | 3.59 |

- **Fix:** Use a **dark, constant reading surface**. Mood colour lives only in one accent, a soft tint, and an ambient glow behind the surfaces, so readability never depends on which mood was detected. Each mood gets an `--accent` (≥3:1 on all surfaces, for fills and meters), an `--accent-text` (≥4.5:1, used ≥6.5:1 in practice) and dark `--on-accent` text (≥6:1). All values are validated in DESIGN_SYSTEM §2.

### P0-5 · Keyboard and screen-reader basics are missing
- **Evidence (DOM probe, `capture_log.txt`):**
  - The textarea has **no label**: no `<label>`, no `aria-label`, and the placeholder is the only name.
  - `focus:outline-none` removes the focus ring, which `desktop_02_focus_textarea.png` shows with no visible indicator.
  - The submit button is `disabled` when the field is empty, so it drops out of the tab order. Tab order on idle is textarea → body → textarea, and nothing explains why the CTA is unavailable.
  - There are **0 live regions**, so loading, results and errors are never announced.
  - The page has one `<h1>`, no `<main>`, and no section headings.
  - Decorative emoji are read aloud (for example "balance scale TextMood DJ headphone"), and the `<title>` contains an emoji.
  - **Ctrl+Enter does not submit** (tested).
  - The CTA is 134×40 px, below the 44 px target height.
  - History rows `hover:scale-105` and there is **no `prefers-reduced-motion`** handling anywhere.
  - External links open new tabs without telling the user.
- **Fix:**
  - Give the composer a visible label ("How are you feeling?") and `aria-describedby` hint text (shortcut and character count).
  - Add a global `:focus-visible` ring (2 px, neutral-light, 2 px offset).
  - Keep the CTA focusable and use `aria-disabled` plus an inline validation message ("Type a few words first").
  - Add one `role="status"` live region and one `role="alert"` region.
  - Use landmarks (`header`, `main`, `aside`/`section` with headings), mark emoji `aria-hidden`, and add the shortcuts Ctrl/⌘+Enter, `/` and Esc.
  - Make every target ≥44×44 px on coarse pointers, gate all motion on reduced motion, and add a "(opens in new tab)" visually hidden suffix to external links.

### P1-6 · Hierarchy and the first screen
- **Evidence:**
  - Desktop 1440×900: a 64 px emoji and the title stack take about 200 px. After a run, the detected mood sits at y≈480 and the player is half below the fold (`desktop_04_sad_result_view.png`).
  - Mobile 375: the header wraps to 4 lines (headphones emoji on its own line, "vibes detected" split), the textarea starts at **y=329**, the CTA at **y=445**, and the player at **y=934**, below the fold (`mobile_01_idle_view.png`, `mobile_03_calm_result_view.png`).
  - The page is a single centred column of up to 896 px, so wide desktops get two thirds empty gradient.
- **Fix:**
  - Shrink the header to a 56–64 px bar: wordmark, server pill, "How it works".
  - On mobile, the composer is the first thing under the header (textarea top ≈ y 120).
  - On ≥1024 px, use a **two-zone layout**. The left zone (sticky) holds composer, presets and history. The right zone holds the **Deck**: mood readout plus track. At 1440×900, composer, CTA, mood name, the triggering keyword and the track poster are all above the fold.
  - The idle Deck shows a 3-step explainer instead of empty space.

### P1-7 · The result card competes with itself
- **Evidence:**
  - The track appears **twice**: a thumbnail-and-title card, then the YouTube embed with the same title burned in.
  - Two loud brand-coloured buttons (`#FF0000`, `#FF6600`) outweigh the primary CTA.
  - The meme GIF is 794×384 on desktop and the largest object on the page.
  - Every section has an emoji icon: five or more emoji per screen, plus emoji in the copy.
  - The coloured left border, the gradient card on a gradient page, and drop shadows on every element make depth noisy.
- **Fix:**
  - Use one track block: a 16:9 poster with an overlaid 56 px Play button. Below it, the title (2-line clamp) and channel, then two **ghost** buttons ("YouTube ↗", "YouTube Music ↗") and a tertiary "Spin another".
  - Move the meme into a collapsed "Show mood GIF" disclosure.
  - Use emoji only as a single decorative glyph next to the mood name.
  - Use one surface style: flat dark panels, a 1 px border, and a raised shadow only on the Deck.

### P1-8 · The YouTube player is heavy, badly sized and sometimes blank
- **Evidence:**
  - `<iframe height="200" width="100%">` is not 16:9: 794×200 on desktop (letterboxed) and 273×200 on mobile.
  - It loads eagerly on every result, pulling the full YouTube player JS (hundreds of KB plus cookies).
  - `mobile_04_fear_result_full.png` shows a **blank 200 px gap** while it boots.
  - The iframe title is the generic "YouTube video player".
  - Fallback tracks (no `embed_url`) render nothing.
- **Fix:**
  - Use a **lazy facade**: show the poster at `aspect-ratio: 16/9` with a Play button labelled "Play ‹title› here". On click, swap in `https://www.youtube-nocookie.com/embed/{video_id}?autoplay=1&rel=0` with `title="YouTube player: ‹title›"`, then move focus to the iframe.
  - In the no-embed state, show the poster or a mood-tinted placeholder and a single "Search on YouTube ↗" button. A failed thumbnail load switches to the placeholder.

### P1-9 · Mobile layout is cramped
- **Evidence:**
  - Nested padding (page `p-6` plus card `p-6`) leaves the textarea **277 px of 375** wide.
  - The result header squeezes the mood name and tagline into about 150 px and wraps "78.0% / confident" onto two lines.
  - The track title wraps one or two words per line ("Dark / Ambience - / Horror / Background…") because the 96 px thumbnail and padding eat the row (`mobile_04_fear_result_full.png`).
  - The YouTube buttons stack at mismatched widths, and history text truncates to about 15 characters ("The meeting got m…").
  - No horizontal overflow was measured (`scrollWidth = 375`), which is good and must be kept.
- **Fix:**
  - Use 16 px page gutters and 16 px panel padding on mobile (no nested padding), so the textarea is 343 px wide.
  - Stack the readout vertically: mood name on its own line, then the quote with the triggering keyword highlighted.
  - Put the poster full width above the title, make buttons full width or 2-up grid, and give history 2-line text clamps.

### P1-10 · History is a dead end, and its times are wrong
- **Evidence:**
  - Rows are plain `div`s: they cannot be clicked, re-run or focused.
  - Timestamps are off by the UTC offset (see §0).
  - `animate-slideIn` is a no-op, because `index.css`, which defines it, is **never imported**.
  - `hover:scale-105` causes layout jitter.
  - The panel title "📊 Your Mood Journey" and the per-row emoji are noise.
- **Fix:**
  - Make each row a `<button>` ("Re-run: ‹text›") with a mood dot and label, a 2-line text clamp, and a `<time datetime>` showing relative time ("2 min ago", absolute time in `title`). Parse timestamps as UTC by appending `Z` when no offset is present.
  - Clicking a row fills the composer and runs it.
  - Add an empty state ("Your last 10 moods will show up here") and a loading skeleton.

### P1-11 · No presets: users must invent text
- **Evidence:** Idle shows an empty box and "Tell me how you feel...". Nothing demonstrates range, so a first-time visitor (or an interviewer) has to guess.
- **Fix:** Add 8 preset chips (one per mood) whose texts are **verified against `mood_simple.py`** to produce the intended label. Clicking a chip fills the composer and submits. See DESIGN_SYSTEM §6.4 for the verified list.

### P2-12 · Background and motion cost
- **Evidence:**
  - The root uses `background-attachment: fixed` (unsupported on iOS Safari; repaints on scroll) plus `transition-all duration-1000`.
  - In full-page captures the gradient stops at the first viewport and the rest of the page is white (`desktop_03_joy_result_full.png`).
  - `index.css`, which is not imported, carries a global `* { transition: … }` and Vite template styles (`body { display:flex; place-items:center }`, light-mode overrides) that would break layout if anyone imported it.
- **Fix:** Use a single fixed, `pointer-events:none` glow layer, a radial gradient on custom properties registered with `@property`. Only colours transition (700 ms), and nothing transitions under reduced motion. Delete the dead stylesheets.

### P2-13 · Performance
- **Evidence:**
  - Every result loads a GIPHY **original** GIF (often several MB) eagerly.
  - Thumbnails are `maxresdefault` (1280×720) shown at 96×54.
  - The YouTube iframe is eager (P1-8).
- **Fix:**
  - Load the GIF only when the meme disclosure opens (`loading="lazy" decoding="async"`, max-height 280 px).
  - Give the poster `loading="lazy"` with fixed width and height plus `aspect-ratio` so there is no layout shift. Use `hqdefault` when `video_id` is present and fall back to `thumbnail`.
  - Self-host fonts in woff2 with `font-display: swap`.

### P2-14 · Hygiene that shows in an interview
- Dead files: `App.css` and `index.css` (Vite template), `tailwind-helpers.css`, `assets/react.svg`, `types/global.d.ts` (SpeechRecognition types for a feature that does not exist), and `emotionAnimations`/`getEmotionAnimation` (unused).
- The 20 themes duplicate one another (`joy`/`happy`, `sad`/`sadness`, …).
- `main.tsx` monkey-patches `console.error` in dev to hide CSP errors.
- `index.html` has the Vite favicon, an emoji `<title>`, no `meta description`, no `theme-color` and no Open Graph tags, so the link previews poorly when shared on a résumé or LinkedIn.
- `ensureSession()` can create **two sessions** if the user submits before the first `/session` call returns, because both calls see an empty `localStorage`. Memoising the in-flight promise inside `ensureSession` keeps its behaviour and fixes this. Treat it as optional.

---

## 2. State coverage matrix

| State | Today | Target (see DESIGN_SYSTEM §6) |
|---|---|---|
| First load / session bootstrap | Nothing shown | Server pill "Connecting…", then "Online". History panel shows a skeleton. |
| Idle, empty input | Disabled black button, no reason | CTA enabled-looking but `aria-disabled`. On press: inline "Type a few words first". Presets visible. Deck shows 3-step explainer. |
| Typing | No count, no shortcut hint | Char count `n / 1000`, hint "Ctrl+Enter to analyze" (⌘ on Mac, hidden on touch) |
| Analyzing (<4 s) | Spinner card, previous result removed | Previous result dimmed with `aria-busy`. CTA busy ("Analyzing…" + equalizer bars). Status: "Reading your words…" |
| Cold start (≥4 s) | Same as above for up to 60 s+ | "Waking up the DJ…" + explanation + elapsed seconds. Server pill shows "Waking". |
| Success | Card appears below, focus untouched, no announcement | Deck updates, accent cross-fades, status announces "Mood: Sadness, likely (78%). Track ready." On mobile the Deck scrolls into view if off-screen. |
| Success, no embed / no track | Blank box / nothing | Placeholder poster + "Search on YouTube ↗", or "No track this time" + Spin another |
| Playing | Iframe always present | Facade swapped for nocookie iframe on click. Deck gets "Playing" label and accent ring. |
| Error (network / 5xx / timeout / 400) | Nothing; unhandled rejection | `role=alert` panel: cause + **Retry** (resends last text) + Dismiss (Esc). Previous result kept. |
| History empty / loading / error | Panel hidden | Empty copy / 3-row skeleton / inline "Couldn't load history · Retry" |

---

## 3. Quick wins (if time is short before the interview)

1. Add the error state with Retry and the cold-start message (P0-1, P0-2).
2. Switch to the dark surface with per-mood accent tokens (P0-4); this fixes most contrast issues at once.
3. Add the label, focus ring, live region and Ctrl/⌘+Enter (P0-5).
4. Drop the random confidence; show the keyword that triggered the mood, plus honest copy (P0-3).
5. Add the YouTube facade at 16:9 and decode entities in titles (P1-8, §0).
6. Fix UTC timestamps and make history rows clickable (P1-10).
7. Add preset chips (P1-11).

Each item is independent and safe to ship on its own.
