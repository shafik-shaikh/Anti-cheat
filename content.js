// Anti-Cheat Guard — content script
// Runs on every page (document_start). Only becomes "armed" (active
// enforcement) when the current URL matches a configured protected pattern,
// or when manually armed from the popup. Everything here is purely
// client-side JS — a determined user with devtools/OS-level tools can still
// defeat it. See README for limitations.

(function () {
  if (window.__antiCheatGuardInjected) return;
  window.__antiCheatGuardInjected = true;

  let armed = false;
  let settings = { protectedPatterns: [] };
  let bannerEl = null;

  function matchesPattern(url, pattern) {
    // Supports simple chrome-style match patterns with '*' wildcards.
    const escaped = pattern
      .split("*")
      .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");
    return new RegExp("^" + escaped + "$").test(url);
  }

  function report(violationType, detail) {
    if (!armed) return;
    chrome.runtime.sendMessage({ type: "REPORT_VIOLATION", violationType, detail }).catch(() => {});
    flashWarning(`${violationType.replace(/_/g, " ")}: ${detail || ""}`);
  }

  // ---------- Overlay UI ----------
  function ensureBanner() {
    if (bannerEl) return bannerEl;
    bannerEl = document.createElement("div");
    bannerEl.id = "ac-guard-banner";
    bannerEl.innerHTML = `
      <span>🛡️ Test monitoring is active — stay in fullscreen, don't switch tabs.</span>
      <button id="ac-guard-fs-btn" type="button">Enter Fullscreen</button>
    `;
    document.documentElement.appendChild(bannerEl);
    bannerEl.querySelector("#ac-guard-fs-btn").addEventListener("click", () => {
      document.documentElement.requestFullscreen().catch(() => {});
    });
    return bannerEl;
  }

  function removeBanner() {
    if (bannerEl) {
      bannerEl.remove();
      bannerEl = null;
    }
  }

  function flashWarning(text) {
    const el = document.createElement("div");
    el.className = "ac-guard-toast";
    el.textContent = "⚠ " + text;
    document.documentElement.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  }

  // ---------- Fullscreen enforcement ----------
  // Chrome will not let a page block a single Esc press from exiting
  // fullscreen — that's an intentional anti-trap protection in the spec.
  // Browser-level accelerators like Ctrl+Tab, Ctrl+W, Ctrl+N, Cmd+1-9, etc.
  // are a similar case: Chrome can act on them independently of the page's
  // JS, so preventDefault() on the keydown alone doesn't reliably stop
  // them. Calling keyboard.lock() with no arguments locks every key on the
  // keyboard, routing all of them to the page instead of letting Chrome
  // consume any as an accelerator — this is the broadest interception this
  // API allows. It's still only active while the page is fullscreen, and
  // Chrome keeps one unblockable safety valve on Escape specifically:
  // holding it ~1-2s force-exits fullscreen regardless of what the page
  // does. No extension can remove that valve — see README. Trackpad/OS
  // gestures (e.g. macOS Mission Control swipes) never reach the keyboard
  // at all, so locking can't touch those either.
  function lockKeyboard() {
    if (navigator.keyboard && navigator.keyboard.lock) {
      navigator.keyboard.lock().catch(() => {});
    }
  }
  function unlockKeyboard() {
    if (navigator.keyboard && navigator.keyboard.unlock) {
      try {
        navigator.keyboard.unlock();
      } catch (e) {}
    }
  }

  let wasFullscreen = false;
  document.addEventListener("fullscreenchange", () => {
    const isFs = !!document.fullscreenElement;
    if (wasFullscreen && !isFs) {
      report("fullscreen_exit", "User exited fullscreen (e.g. held Esc past the browser's safety-valve timeout)");
      unlockKeyboard();
      ensureBanner();
    } else if (isFs) {
      lockKeyboard();
      removeBanner();
    }
    wasFullscreen = isFs;
  });

  // ---------- Tab-hidden / focus-loss detection ----------
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      report("tab_hidden", "Tab switched or window minimized");
    }
  });

  window.addEventListener("blur", () => {
    if (armed && document.hasFocus() === false) {
      report("window_blur", "Browser window lost focus (alt-tab or other app)");
    }
  });

  // ---------- Copy / paste / cut / context menu / selection ----------
  const blockedClipboardEvents = ["copy", "cut", "paste", "contextmenu"];
  blockedClipboardEvents.forEach((evt) => {
    document.addEventListener(
      evt,
      (e) => {
        if (!armed) return;
        e.preventDefault();
        e.stopPropagation();
        report(evt === "contextmenu" ? "right_click" : evt, "Blocked " + evt);
      },
      true
    );
  });

  document.addEventListener(
    "selectstart",
    (e) => {
      if (!armed) return;
      e.preventDefault();
    },
    true
  );

  // ---------- Keyboard shortcuts: default-deny ----------
  // Rather than blocking a curated list of specific combos (which leaves
  // anything not on the list free to use), block by default: any key
  // pressed with Ctrl/Cmd/Alt held, every function key (F1-F12), Escape,
  // and PrintScreen. Plain typing — letters, digits, Shift+letter for
  // capitals, and every Shift+symbol (!@#$%^&*(){}:"<>?_+|~ etc.) — stays
  // untouched, since none of those involve Ctrl/Cmd/Alt. Only Shift+F2 (the
  // supervisor combo) and the two code-editor shortcuts below are let
  // through despite using a modifier.
  function isBlockedKeyEvent(e) {
    const isFunctionKey = /^F([1-9]|1[0-9]|2[0-4])$/.test(e.key); // F1-F24
    const hasModifier = e.ctrlKey || e.metaKey || e.altKey;
    return hasModifier || isFunctionKey || e.key === "Escape" || e.key === "PrintScreen";
  }

  // Code-editor essentials that need Ctrl/Cmd and must keep working so the
  // candidate can actually write code: comment-toggle and select-next-
  // occurrence. (Tab/Shift+Tab for indent, and every plain punctuation key
  // for => -> == != <= >= && || //, already pass through untouched above
  // since none of them involve Ctrl/Cmd/Alt.)
  function isAllowedEditorShortcut(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
    const key = e.key.toLowerCase();
    return key === "/" || key === "d";
  }

  // ---------- Supervisor exit combo ----------
  // Shift+F2: F-keys (unlike F5) aren't claimed by Chrome for anything on a
  // normal page, so a content script reliably receives this combo.
  const DEFAULT_PIN_HASH = "d874e4e4a5df21173b0f83e313151f813bea4f488686efe670ae47f87c177595"; // sha256("304")

  function isSupervisorCombo(e) {
    return e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "F2";
  }

  async function sha256Hex(text) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  async function handleSupervisorExit() {
    const { supervisorPinHash } = await chrome.storage.sync.get({ supervisorPinHash: DEFAULT_PIN_HASH });
    if (!supervisorPinHash) {
      flashWarning("No supervisor PIN set — configure one in extension Settings to enable override exit.");
      report("supervisor_override_blocked", "Exit combo pressed but no PIN is configured");
      return;
    }
    const entered = window.prompt("Supervisor override — enter exit PIN:");
    if (entered === null) return; // cancelled
    const hash = await sha256Hex(entered);
    if (hash === supervisorPinHash) {
      report("supervisor_override_success", "Correct PIN entered — session disarmed");
      unlockKeyboard();
      setArmed(false);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    } else {
      report("supervisor_override_failed", "Incorrect PIN entered");
      flashWarning("Incorrect PIN.");
    }
  }

  document.addEventListener(
    "keydown",
    (e) => {
      if (!armed) return;

      if (isSupervisorCombo(e)) {
        e.preventDefault();
        e.stopPropagation();
        handleSupervisorExit();
        return;
      }

      if (isAllowedEditorShortcut(e)) {
        return;
      }

      if (isBlockedKeyEvent(e)) {
        e.preventDefault();
        e.stopPropagation();
        report(
          e.key === "Escape" ? "fullscreen_exit_blocked" : "blocked_shortcut",
          e.key === "Escape"
            ? "Single Esc press intercepted via Keyboard Lock"
            : [e.ctrlKey && "Ctrl", e.metaKey && "Cmd", e.altKey && "Alt", e.shiftKey && "Shift", e.key]
                .filter(Boolean)
                .join("+")
        );
      }
    },
    true
  );

  // ---------- DevTools heuristic (window size diff; best-effort, not reliable) ----------
  let devtoolsWarned = false;
  setInterval(() => {
    if (!armed) return;
    const threshold = 160;
    const widthDiff = window.outerWidth - window.innerWidth;
    const heightDiff = window.outerHeight - window.innerHeight;
    const likelyOpen = widthDiff > threshold || heightDiff > threshold;
    if (likelyOpen && !devtoolsWarned) {
      devtoolsWarned = true;
      report("devtools_suspected", "Window size diff suggests DevTools panel is open");
    } else if (!likelyOpen) {
      devtoolsWarned = false;
    }
  }, 1500);

  // ---------- Messages from background/popup ----------
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "SET_ARMED") {
      setArmed(msg.value);
      sendResponse({ ok: true });
    }
  });

  function setArmed(value) {
    armed = value;
    if (armed) {
      wasFullscreen = !!document.fullscreenElement;
      if (wasFullscreen) {
        lockKeyboard();
      } else {
        ensureBanner();
      }
      chrome.runtime.sendMessage({ type: "ARM_TAB" }).catch(() => {});
    } else {
      unlockKeyboard();
      removeBanner();
      chrome.runtime.sendMessage({ type: "DISARM_TAB" }).catch(() => {});
    }
  }

  // popup.js injects a script (via chrome.scripting.executeScript) that
  // dispatches this event to arm/disarm, rather than calling a shared JS
  // global — a global set here isn't reliably visible to a separately
  // injected script across world boundaries, but the DOM (and therefore
  // events dispatched on window) always is. The injected script is what
  // carries the click's user-gesture standing, letting it also call
  // requestFullscreen() in the same breath.
  window.addEventListener("ac-guard-set-armed", (e) => {
    setArmed(!!(e.detail && e.detail.armed));
  });

  // ---------- Auto-arm based on configured protected URL patterns ----------
  chrome.storage.sync.get({ protectedPatterns: [] }, (stored) => {
    settings = stored;
    const url = location.href;
    const autoArm = (stored.protectedPatterns || []).some((p) => matchesPattern(url, p));
    if (autoArm) setArmed(true);
  });

  // ---------- Re-sync with background on every load ----------
  // A page navigation or reload resets this content script's in-memory
  // `armed` flag to false, but the background service worker still
  // remembers this tab as armed. Without this check, the popup would show
  // "Protection active" (stale, from before the navigation) while the
  // fresh page underneath has no enforcement running at all — banner,
  // fullscreen, and blocking would silently stop working. Re-arming here
  // (and logging it) keeps the two in sync and surfaces the navigation as
  // a loggable event in its own right.
  chrome.runtime.sendMessage({ type: "CHECK_ARMED" }, (res) => {
    if (chrome.runtime.lastError) return;
    if (res && res.armed && !armed) {
      setArmed(true);
      report("page_reloaded_or_navigated", "Page reloaded/navigated while armed — re-armed automatically");
    }
  });
})();
