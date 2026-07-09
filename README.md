# Exam Anti-Cheat Guard (Chrome Extension)

A Manifest V3 Chrome extension that enforces basic exam/test-taking rules on
a page while it's "armed":

- Arming from the popup goes fullscreen immediately — no separate click
- Locks the entire keyboard via the Keyboard Lock API while fullscreen —
  intercepts Esc (fullscreen exit), Ctrl+Tab/Ctrl+Shift+Tab (tab switching),
  and every other browser-level accelerator (Ctrl+W, Ctrl+N, Cmd+1-9, etc.)
  so they reach the page instead of being consumed by Chrome directly (see
  limitations below for what this still can't cover)
- Flags tab switches, window minimizing, and losing OS focus (alt-tab)
- Flags opening a new tab while armed (and can auto-close it in strict mode)
- Blocks copy, cut, paste, right-click/context menu, and text selection
- Default-deny keyboard policy while armed: **every** Ctrl/Cmd/Alt combo and
  every function key (F1-F24) is blocked, plus Escape and PrintScreen. Plain
  typing, Shift+letter (capitals), and every Shift+symbol
  (`!@#$%^&*(){}:"<>?_+|~` etc.) still work, since none of those touch
  Ctrl/Cmd/Alt — so coding patterns like `=>`, `->`, `==`, `!=`, `&&`, `||`,
  `//` all type normally. Two Ctrl/Cmd shortcuts are explicitly allowed
  through despite the default-deny rule, since they're essential for writing
  code: **Ctrl/Cmd+/** (comment toggle) and **Ctrl/Cmd+D** (select next
  occurrence). Everything else needing a modifier is blocked; the only other
  exception is `Shift+F2`, the supervisor exit combo below
- Best-effort DevTools-open heuristic (window size diff)
- Logs every violation with a timestamp — **tracking only, no lockout.**
  There is no violation-count threshold that locks the page; violations
  just accumulate in the log for review. The only "enforcement" is each
  block doing what it already does in the moment (the keystroke/paste/etc.
  itself doesn't go through) — nothing escalates based on how many have
  piled up
- A hidden supervisor exit combo (`Shift+F2`) prompts for a PIN (default
  `304`, configurable in Settings, stored as a SHA-256 hash) to disarm and
  exit — nothing else is supposed to get you out while armed
- Popup shows live status + violation log; options page configures which
  URLs auto-arm, strict mode, and the supervisor PIN

## Load it in Chrome

1. Open `chrome://extensions`
2. Enable **Developer mode** (top right)
3. Click **Load unpacked** and select this folder
   (`/Users/shafikshaikh/Documents/Anti-cheat`)
4. Pin the extension from the toolbar puzzle-piece icon for quick access

## Using it

- **Manual arming**: click the toolbar icon → "Arm this tab" on whatever
  page you want protected. Click "Disarm this tab" to stop.
- **Auto-arming**: open Settings (toolbar icon → Settings, or right-click
  the icon → Options) and add a match pattern such as
  `*://exam.mysite.com/*`. Any tab whose URL matches will arm itself the
  moment it loads — no manual step needed.
- Arming from the popup goes fullscreen immediately. If arming happens some
  other way (auto-arm on load) before fullscreen is engaged, a red banner
  with an "Enter Fullscreen" button appears as a fallback — a real click is
  required since browsers don't let JS force fullscreen on its own.
  Violations show as toast notifications and accumulate in the popup's log,
  purely for review — nothing auto-locks the page based on the count.

## The supervisor exit combo

Ships with the PIN **`304`** already active — press **`Shift+F2`** while a
tab is armed, enter `304`, and it disarms + exits fullscreen. `Shift+F2` was
picked over something like `Shift+F5` because Chrome itself reserves
Ctrl/Shift+F5 for a hard page reload — the browser handles that shortcut
before a content script ever sees it, so it can't be relied on. F-keys like
F2 aren't claimed by Chrome on a normal page, so it reliably reaches the
content script. Change the PIN any time in **Settings → Supervisor exit
PIN**; wrong PIN or a cleared PIN just logs the attempt and does nothing.

**This is defense in depth, not a vault — and a 3-digit PIN is weak on
purpose only if you leave it as-is.** The PIN check runs in the extension's
own JS, fully readable by anyone who opens `chrome://extensions` → Inspect
views or just reads the unpacked files in this folder. `304` is a 3-digit
PIN — only 1000 possibilities, and it's the documented default anyone can
read right here — so **change it before relying on this for anything real**.
The actual enforcement boundary here is "raises the bar for a casual
test-taker," not "cryptographically secure lockdown."

## Why Escape can't be *fully* blocked

Browsers deliberately prevent web pages from trapping users in fullscreen —
by default, one Esc press always exits fullscreen, no matter what
`preventDefault` calls a page makes. The **Keyboard Lock API**
(`navigator.keyboard.lock()`, called with no arguments here to lock the
whole keyboard) is the sanctioned way to intercept Esc — and every other
browser accelerator, like Ctrl+Tab — so the page can act on them instead.
But Chrome keeps its own safety valve specifically on Escape, on top of
Keyboard Lock: **holding it down for roughly 1–2 seconds force-exits
fullscreen regardless of anything the page does**, showing an on-screen
"release to exit fullscreen" indicator. No extension, and no amount of JS,
can remove that valve — it's enforced by the browser itself, specifically
so a page (malicious or not) can never permanently trap a user in
fullscreen. Any fullscreen exit — via the safety valve or otherwise — is
still logged as a violation.

If you need enforcement stronger than a browser will ever allow a normal
extension to provide, that's what dedicated lockdown browsers (Safe Exam
Browser, Respondus LockDown Browser) or OS-level kiosk mode are for — they
run as a separate native process with OS privileges an extension doesn't
have.

## Replacing the icons

The icons in `icons/` are plain generated placeholders (solid red squares).
Swap `icons/icon16.png`, `icon48.png`, `icon128.png` with your own artwork —
same filenames, same sizes.

## Important limitations — read before relying on this

This is a **client-side browser extension**. It raises the bar for casual
cheating but cannot provide airtight enforcement:

- A user with admin rights can disable/remove the extension, use a different
  browser profile, or edit `chrome://extensions` at any time.
- DevTools detection is a heuristic (compares outer/inner window size) and
  can be defeated (e.g. undocked devtools on a second monitor, or opening
  devtools before entering fullscreen).
- It cannot see or block OS-level actions: a second physical device, phone
  camera, screenshot via OS shortcut, screen recording software, or another
  monitor.
- `Alt+Tab`/OS-level app switching is detected via `window blur`, but some
  OS window managers and virtual-machine setups can behave differently.
- Content scripts don't run on `chrome://` pages, the Chrome Web Store, or
  in other browsers — this only works in Chromium-based browsers with the
  extension installed and enabled.
- **macOS trackpad swipe gestures (3/4-finger swipe between Spaces or
  full-screen apps) cannot be blocked by this extension, or by any browser,
  or by any web page.** macOS intercepts that gesture at the OS/window-manager
  level before it ever becomes a browser event — there is no JS API that
  ever sees it. The only way to stop it is on the exam machine itself:
  **System Settings → Trackpad → More Gestures → turn off "Swipe between
  full-screen applications"** (and disable Mission Control swipe in the
  same panel). If you're setting up exam machines, do this as part of
  machine prep, not something the extension can enforce remotely.

For anything with real stakes (certification exams, graded assessments),
pair this with server-side signals (webcam proctoring, browser lockdown
kiosk mode, IP/session checks) rather than relying on the extension alone.

## Legal / ethical note

Monitoring copy/paste, tab switches, and fullscreen state is a form of user
surveillance. Disclose to test-takers that this monitoring is active and
what is logged, and make sure it complies with your organization's policies
and applicable privacy law before deploying it.

## File overview

| File | Purpose |
|---|---|
| `manifest.json` | MV3 manifest wiring everything together |
| `background.js` | Service worker: violation storage, badge, cross-tab detection (new tabs) |
| `content.js` | Injected on every page: fullscreen/visibility/clipboard/keyboard enforcement |
| `overlay.css` | Styles for the banner and toast warnings |
| `popup.html/js/css` | Toolbar popup: arm/disarm + live violation log |
| `options.html/js/css` | Settings page: protected URL patterns, strict mode, supervisor PIN |
| `icons/` | Toolbar/store icons (placeholders — replace with your own) |
