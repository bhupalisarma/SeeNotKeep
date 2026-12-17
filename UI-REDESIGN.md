# SeeNotKeep: UI Redesign Brief ("Stamp")

## Goal
Restyle the existing frontend to the approved "Stamp" design: Industrial Editorial Minimalism. Dark, matte, editorial, inspired by physical documents, archival type and security stamps. Premium through restraint, not decoration.

## Hard rules
- Frontend only. Do not change the backend, the API contract, the encryption/watermark/EXIF logic, or storage formats.
- Preserve all existing functionality. Add no new features.
- Every security-related visual must reflect real app state (never fake it with timers):
  - progress steps map to the real stripping → encrypting → uploading calls;
  - "Location data removed" shows only after the stripper has actually run;
  - stamps and statuses come from real API responses;
  - "Revoked" appears only after DELETE returns 204.
- Dark theme only. No light mode.
- Self-host fonts as WOFF2 (@fontsource/space-grotesk and @fontsource/ibm-plex-mono, Latin subset, weights 400/500/600 only). No Google Fonts requests. Keep the CSP strict (font-src 'self').
- Icons: lucide-react only, strokeWidth={1.5} everywhere, sizes 14/16/18/20. No emoji, no filled icons.
- No animation library. Use CSS transitions/keyframes, and the View Transitions API only where noted, with a no-op fallback.
- Animate transform and opacity only (exception: border/background colour transitions on hover/selected).
- Respect prefers-reduced-motion: disable every decorative animation and keep functional feedback (hold-to-confirm fill, progress bar) as instant state changes.
- Full keyboard support and visible focus everywhere. All existing tests must keep passing (update selectors and copy assertions where the UI text changed); add the new tests listed below.
- Work phase by phase (see Build order). After each phase: build, run unit and e2e tests, fix, then summarise.

## Design tokens (CSS custom properties in one tokens.css)
- --bg #131313 (graphite background)
- --surface #1C1C1C (inputs, link field, active nav pill)
- --surface-2 #161616 (drop zone)
- --border #2C2C2C (all 1px rules and borders)
- --border-dashed #3A3A38
- --accent #F5A623 (amber; primary buttons, selected states, stamps, focus ring)
- --accent-soft rgba(245,166,35,0.08) (selected pill background)
- --on-accent #1A1206 (text on amber)
- --text #EDECE7 (warm off-white)
- --text-2 #969692 (secondary)
- --placeholder #858580
- --doc #EDECE7 (ivory document surface), --doc-card #F4F3EF, --doc-ink #1F1D19, --doc-muted #5C5A53, --doc-border #CFCCC2
- --watermark rgba(19,19,19,0.22)
- --ok #4CAF7A (status dot only), --danger #E5484D, --danger-text #F08A8D, --danger-border #4A2A2B (revoke button, revoked status only)
- Radius: 6px (pills, small buttons), 8px (inputs, primary buttons, document), 10px (drop zone). Nothing rounder except circles.
- Borders always 1px (stamps 1.5px). Shadows: none.
- Focus: 2px solid --accent outline, 2px offset, on :focus-visible.

## Typography
- Space Grotesk for all UI text. IBM Plex Mono for watermarks, stamps, timestamps, countdowns, IPs, labels and technical metadata.
- Weights 400 to 600 only. Headings letter-spacing -0.03em.
- Scale (desktop / phone):
  - H1: 40/30px, 600, line-height 1.1
  - Page H1 (My links, Viewer pages): 32/28px
  - Body: 16/15px, line-height 1.55
  - Small: 13–14px
- Mono label: 11px, uppercase, letter-spacing 0.12em, colour --text-2.
- Mono data: 12px, letter-spacing 0.06em. Values inside mono rows use --text.

## Layout
- Max content width 1120px, side padding 32px (desktop) / 20px (≤640px).
- Header: logo left; nav right as a segmented control (1px border, radius 8, padding 3; active tab = --surface pill). Bottom border 1px.
- Logo: a 28px circle with a 1.5px amber border containing the lucide Eye icon, then "SeeNotKeep" (600, -0.02em).
- Recipient pages (viewer) show the logo only, with a right-side mono label "ENCRYPTED DOCUMENT" and a Lock icon. Phone shows just "ENCRYPTED".
- Prefer rules (1px lines) and whitespace over cards. No nested cards, no badges.
- Touch targets ≥ 44px. Breakpoint 640px: columns stack, full-width buttons.

## Shared components
- PrimaryButton: height 52, radius 8, amber bg, --on-accent text, 600.
- SecondaryButton: transparent, 1px border, --text.
- Optical press on all buttons: transform scale(0.97) on :active, 120ms.
- Pill (preset): min-height 44, radius 6, 1px border. Selected: amber border + amber text + --accent-soft background. aria-pressed.
- Input: height 48, radius 8, --surface bg, 1px border, 15px text (16px on phone to avoid iOS zoom). The label sits above it at 13px --text-2.
- DocumentFrame: ivory surface (radius 8) holding the user's watermarked image.
- Stamp: inline-block, mono 500, letter-spacing 0.14–0.18em, 1.5px border, radius 6, rotated -6° to -7°, --bg background.
  - Amber for the sealed stamp ("SEEN · NOT KEPT" plus "EXPIRES {date}").
  - --text-2 for EXPIRED / ALL VIEWS USED / 404.
  - --danger for REVOKED.

## Pages

### 1. Create: no document (/)
- Two columns, 56px gap. Phone order: heading, drop zone, fields, button.
- Left column:
  - mono label "NEW LINK"
  - H1 "Share a view,\nnot a copy."
  - body: "Your ID is watermarked for one recipient and encrypted on this device. The link stops working on your terms."
  - Fields: For (placeholder "Who are you sharing with?") and Purpose ("e.g. Check-in, rental agreement").
  - Access: label, then preset pills (Landlord, Airbnb, Hotel, HR / Job, Custom), then a mono summary line, e.g. "EXPIRES 19 DEC 2026 · 3 VIEWS" (from the real preset logic). Custom reveals the existing date and view-limit inputs inline.
  - Disabled "Create link" button (transparent, border, --placeholder text) with the caption "Choose a document to continue".
- Right column:
  - Drop zone: dashed 1px --border-dashed, radius 10, --surface-2, aspect 16/11, amber Upload icon. Text "Drop your ID here" plus "or choose a file · JPEG or PNG, up to 5 MB". Phone copy: "Choose your ID" plus "Photo or file · JPEG or PNG, up to 5 MB".
  - Hover/drag-over: border turns amber (160ms).
  - Under the drop zone, mono row: "STAYS ON THIS DEVICE UNTIL ENCRYPTED" · "PHOTO LOCATION DATA REMOVED".

### 2. Create: document chosen (same route)
- Left column:
  - The file row between two 1px rules: FileImage icon, file name, mono meta "1.8 MB · JPEG · LOCATION DATA WILL BE REMOVED", and a text button "Replace".
  - The rest of the form as on page 1. The button becomes amber "Create link"; caption "Only the encrypted copy leaves this device."
- Right column:
  - mono header row "PREVIEW" · "WHAT THEY WILL SEE", then the live watermarked preview canvas in DocumentFrame.
  - Below it, a mono line "WATERMARK · FOR {RECIPIENT} · {PURPOSE} · {DD-MMM-YYYY}".
- Live Watermark Reflow: re-render the watermark as the user types (debounce ~120ms, fade the watermark layer 150ms; no layout shift).
- Button to Progress: on click the button keeps its size, turns --surface with a border, and its label steps through "Removing metadata…" → "Encrypting…" → "Uploading…", driven by the real async steps. A 3px amber bar along the bottom edge grows with scaleX per real step. aria-busy="true", and announce the step via aria-live. On error, return to the normal button and show the existing error message.

### 3. Link ready
- Left column:
  - mono label "LINK READY" in amber; H1 "Sealed for {recipient}."
  - body: "Send this link to them. It stops working after {N} views or on {date}, whichever comes first." Wording adapts to unlimited views ("It stops working on {date}.").
  - Link field: one bordered row (--surface) with the link in mono (ellipsis), then a Copy button and a Share button, separated by 1px dividers. Share is hidden if navigator.share is unsupported.
  - Phone: the link gets its own full row, with [Copy link] and [Share, amber primary] side by side underneath.
  - Icon Morph: Copy → Check plus "Copied" for 1.6s (crossfade/scale 150ms).
  - mono row: "EXPIRES IN {live countdown D H M S}" · "VIEWS 0 / {N}".
  - Backup prompt (not a card): a 1px top rule, amber Download icon, "Back up your links", body "Revoking needs a token saved in this browser. If you clear it or switch devices, restore from a backup file.", and a secondary "Download backup" button.
  - A plain text link "Create another link".
- Right column: the same watermarked preview, with the amber stamp overlapping its top-right corner.
- Stamp Impact: the stamp enters once (from scale 1.5 and opacity 0 to rest, 260ms, slight overshoot, 200ms delay).
- Shared Layout Transition: the preview moves from the Create layout into this layout with the View Transitions API (fallback: none).

### 4. Viewer: before opening (/s/:id, status ACTIVE)
- Single column, max-width 560px.
- A sealed placeholder: an ivory surface with a stylised redacted card (solid ink bars) and an amber-bordered Lock seal in the centre (decorative, aria-hidden).
- mono label "SHARED WITH YOU"; H1 "Someone shared a document with you."
- body: "It's watermarked for you and decrypts on this device only. Opening it uses one of its views."
- mono row between rules: "EXPIRES {date}" · "IN {countdown}" (from status expiresAt only; the status API has no recipient or views, so don't show them).
- Amber "View document" button with the Eye icon; caption "We never save it to your device."
- Keep the existing click-to-open behaviour (/open only on click).

### 5. Viewer: document open
- Max-width 820px. Header right: a secondary "Close document" button (X icon); phone: "Close".
- mono row: "VIEW COUNTED · {local time of the successful /open}" · "LINK EXPIRES IN {countdown}".
- The decrypted image in DocumentFrame (aspect follows the image).
- Redaction Sweep: a --bg panel covers the image and slides off once (translateX 0 → 101%, 420ms, ease-in-out, 150ms delay) after decryption succeeds.
- Caption: "This copy is watermarked for the person it was shared with. Closing it doesn't give the view back."
- Keep the existing object-URL revoke, no-drag and no-context-menu behaviour.

### 6. Viewer: unavailable states
- Single column, max-width 560px, left-aligned, generous top padding.
- Each state has a mono label, H1, body, and either a stamp or an icon:

| State | Stamp / icon | Label | H1 | Body |
|---|---|---|---|---|
| EXPIRED | stamp "EXPIRED" (grey) | LINK EXPIRED | This link has expired. | The sender set it to stop working on {date if known, else "its expiry date"}. Ask them for a new link if you still need the document. |
| REVOKED | stamp "REVOKED" (danger) | LINK REVOKED | The sender revoked this link. | It no longer opens, and its encrypted copy has been deleted. Ask the sender if you still need the document. |
| LIMIT_REACHED | stamp "ALL VIEWS USED" (grey) | VIEW LIMIT REACHED | This link has been fully viewed. | It allowed a set number of views and all of them have been used. Ask the sender for a new link. |
| NOT_FOUND | FileX icon | NOT FOUND | This link doesn't exist. | Check that you copied the whole link, including everything after the # sign. |
| Decrypt error / bad key | TriangleAlert icon (amber) | COULDN'T DECRYPT | This document couldn't be opened. | The key in the link is missing or damaged. Ask the sender to send the full link again. This attempt used one view. (Bad-key-before-API case: drop the last sentence.) No retry button. |
| Network error | WifiOff icon | CONNECTION PROBLEM | Can't reach SeeNotKeep right now. | Check your connection and try again. If the service was idle, it can take up to a minute to wake up. Secondary "Try again" button (RotateCcw icon). |

- Stamp Impact plays once when a stamp state appears.

### 7. My links (/links)
- mono label "{N} LINKS ON THIS DEVICE"; H1 "My links". Right side: secondary "Back up" (Download icon) and "Restore" (Upload icon). Phone: two equal full-width buttons under the title.
- Restore result: a dismissible mono status line under the header rule, e.g. "RESTORED 1 · ALREADY HERE 2 · SKIPPED 1 INVALID" (amber Check icon, X dismiss). Use the existing restore result.
- List (ul) of rows separated by 1px rules. Desktop row:
  - status (dot + mono label, 120px column): ACTIVE = --ok dot + --text; REVOKED = --danger dot + --danger-text; EXPIRED / LIMIT REACHED / NOT FOUND = grey;
  - recipient (16px, 500) and purpose (13px, --text-2);
  - mono "LEFT {live countdown short, e.g. 1D 23H}";
  - mono "VIEWS {used} / {limit or ∞}";
  - actions column (fixed width, right-aligned): "Log" (ChevronDown rotates 180° when open), plus "Hold to revoke" (active only) or "Remove" (not found).
- Phone row: a top line with status left and "LEFT · VIEWS" right; then recipient/purpose; then full-width "Access log" and "Hold to revoke" buttons side by side.
- Inline Expansion: the access log opens under the row (height via grid-template-rows 0fr → 1fr, 200ms). Each entry in mono: time, result (VIEWED in --text, blocked reasons in --danger-text), IP, browser.
- Hold to Confirm (revoke): a danger-outlined button labelled "Hold to revoke".
  - Press and hold (pointer) or hold Enter/Space (keyboard) for 1200ms. A fill layer grows with scaleX, linear 1200ms. Release early to cancel (150ms ease-out back).
  - On completion, call the existing revoke. aria-label "Hold to revoke the link for {recipient}". Provide screen-reader instructions via aria-describedby.
  - Reduced motion: the same hold time, with the fill as a stepped/instant state.
- Seal Morph: after a 204, the status label crossfades to REVOKED (danger) and the countdown changes to "—".
- Rolling Numbers: when the views count changes after a refresh, digits roll vertically (150ms). Reduced motion: no roll.
- Skeleton Handoff: while statuses load, show stored recipient/purpose immediately with shimmer-free grey placeholder bars for status/left/views. Crossfade to real values (150ms); no layout shift.
- Layout Spring: when a row is removed, the rows below close the gap (transform-based, 220ms, slight spring via cubic-bezier).
- Footer mono note: "SHARE LINKS AREN'T STORED HERE — THEY CONTAIN THE KEY. KEEP THE MESSAGE YOU SENT."
- Keep existing behaviours: max 4 concurrent fetches, offline error with retry, Not found + Remove.

### 8. My links: empty
- Header as page 7 with "0 LINKS ON THIS DEVICE".
- A centred empty block between two rules: Link2Off icon (grey), H2 "No links on this device yet", body "Links you create here appear in this list. Made them in another browser? Restore them from your backup file."
- Amber "Create a link" (Plus icon) and secondary "Restore from backup" (Upload icon). Phone: stacked, full width.

### 9. Page not found (catch-all)
- Grey stamp "404 · NO RECORD"; H1 "There's no page here."
- body "If someone sent you a link, check that you copied all of it, including everything after the # sign."
- An amber text link "Go to Create →".

## Motion summary (use only these)
| Interaction | Where | Spec |
|---|---|---|
| Tab Pill Glide | header nav | active pill slides between tabs, transform 200ms cubic-bezier(.2,.8,.2,1) |
| Optical Press | all buttons | scale(0.97) on :active, 120ms |
| Directional Hover | My links rows (desktop) | background tint enters from the pointer's side, 160ms |
| Live Watermark Reflow | Create | debounced re-render, 150ms fade |
| Button to Progress | Create link | real-step driven, 250ms bar steps |
| Stamp Impact | Link ready, unavailable states | 240–260ms, once |
| Icon Morph | Copy → Check | 150ms |
| Expiry Countdown | Link ready, viewer, My links | 1s tick, text only |
| Redaction Sweep | document reveal | 420ms, once |
| Shared Layout Transition | Create → Link ready preview | View Transitions API |
| Hold to Confirm | revoke | 1200ms |
| Seal Morph | status change to REVOKED | 180ms crossfade |
| Inline Expansion | access log | 200ms |
| Skeleton Handoff | My links loading | 150ms crossfade |
| Rolling Numbers | view counts | 150ms |
| Layout Spring | row removal | 220ms |

Do NOT add: Search Expand, Origin-Aware Menu, Toggle Squash, Velocity Tilt, Paper Physics, Magnetic Button.

## Strictly avoid
Purple/blue gradients, glassmorphism, glows, blobs, particles, oversized hero type, heavy shadows, rounded "SaaS" cards, generic security illustrations, decorative motion.

## Tests to add or update
- Unit: the countdown formatter; the views formatter (∞ for unlimited); the preset → summary line.
- E2E:
  - the progress label steps appear in order during a real create;
  - "Location data removed" text only appears after the stripping step;
  - Copy shows "Copied" then reverts;
  - the stamp shows the real expiry date;
  - hold-to-revoke: a short press does NOT revoke; a 1.2s hold does; keyboard hold works; REVOKED only appears after the 204;
  - prefers-reduced-motion emulation: the redaction panel and stamp have no running animations;
  - every unavailable state renders its copy;
  - mobile viewport (390×844): no horizontal scroll on every page;
  - the production CSP still passes with self-hosted fonts (no requests to fonts.googleapis.com).

## Build order
1. Foundations: tokens.css, self-hosted fonts, lucide-react, base styles, focus styles, header and nav (with Tab Pill Glide), shared buttons/inputs/pills, Stamp and DocumentFrame components.
2. Create (empty + chosen), with Live Watermark Reflow and Button to Progress tied to real steps.
3. Link ready (copy/share, countdown, backup prompt, Stamp Impact, Shared Layout Transition).
4. Viewer: before opening, document open (Redaction Sweep), and all unavailable states.
5. My links, empty and 404 (Hold to Confirm, Inline Expansion, Seal Morph, Skeleton Handoff, Rolling Numbers, Layout Spring, Directional Hover).
6. Responsive pass at 390px, reduced-motion pass, keyboard/a11y pass (axe in e2e if cheap), and a performance check (bundle size before/after; no layout thrash).
