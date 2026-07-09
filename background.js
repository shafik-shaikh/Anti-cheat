// Anti-Cheat Guard — background service worker
// Centralizes violation logging, badge updates, and cross-tab enforcement
// (new-tab blocking, window-blur detection). Per-tab detection of
// fullscreen-exit / copy / paste / right-click / devtools happens in content.js.

const DEFAULT_SETTINGS = {
  protectedPatterns: [], // e.g. ["*://exam.example.com/*"]
  strictMode: false, // if true: auto-close stray new tabs & try to refocus the armed tab
};

async function getSettings() {
  const stored = await chrome.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function getArmedTabs() {
  const { armedTabs } = await chrome.storage.session.get({ armedTabs: {} });
  return armedTabs;
}

async function setArmedTabs(armedTabs) {
  await chrome.storage.session.set({ armedTabs });
}

async function getViolations() {
  const { violations } = await chrome.storage.local.get({ violations: {} });
  return violations;
}

// Tracking only — violations are logged and counted, but nothing here ever
// takes action against the tab (no lockout, no forced exit) purely on
// count. Enforcement stays limited to the specific things each violation
// type already does (blocking the keystroke/paste/etc. itself).
async function addViolation(tabId, type, detail) {
  const violations = await getViolations();
  const list = violations[tabId] || [];
  list.push({ type, detail: detail || "", time: Date.now() });
  violations[tabId] = list;
  await chrome.storage.local.set({ violations });
  await updateBadge(tabId, list.length);

  chrome.runtime.sendMessage({
    type: "VIOLATION_LOGGED",
    tabId,
    count: list.length,
    entry: list[list.length - 1],
  }).catch(() => {});

  return list.length;
}

async function updateBadge(tabId, count) {
  try {
    await chrome.action.setBadgeText({ tabId, text: count > 0 ? String(count) : "" });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: "#d32f2f" });
  } catch (e) {
    // tab may be gone
  }
}

// --- Messages from content scripts / popup ---
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      const tabId = sender.tab ? sender.tab.id : msg.tabId;

      if (msg.type === "ARM_TAB") {
        const armed = await getArmedTabs();
        armed[tabId] = true;
        await setArmedTabs(armed);
        sendResponse({ ok: true });
      } else if (msg.type === "DISARM_TAB") {
        const armed = await getArmedTabs();
        delete armed[tabId];
        await setArmedTabs(armed);
        sendResponse({ ok: true });
      } else if (msg.type === "CHECK_ARMED") {
        const armed = await getArmedTabs();
        sendResponse({ armed: !!armed[tabId] });
      } else if (msg.type === "REPORT_VIOLATION") {
        const count = await addViolation(tabId, msg.violationType, msg.detail);
        sendResponse({ ok: true, count });
      } else if (msg.type === "GET_STATE") {
        const armed = await getArmedTabs();
        const violations = await getViolations();
        const settings = await getSettings();
        sendResponse({
          armed: !!armed[msg.tabId],
          violations: violations[msg.tabId] || [],
          settings,
        });
      } else if (msg.type === "RESET_LOG") {
        const violations = await getViolations();
        delete violations[msg.tabId];
        await chrome.storage.local.set({ violations });
        await updateBadge(msg.tabId, 0);
        sendResponse({ ok: true });
      } else {
        sendResponse({ ok: false });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  })();
  return true; // keep channel open for async sendResponse
});

// NOTE: intra-browser tab switching and OS-level focus loss are detected by
// content.js itself (document visibilitychange / window blur), which is a
// more direct signal than watching tab-activation events from here. This
// avoids double-logging the same event from two places. The background
// worker only handles the one signal a page can't see on its own: a brand
// new tab being opened next to it.

// --- Detect a brand-new tab opened while an armed tab exists ---
chrome.tabs.onCreated.addListener(async (newTab) => {
  const armed = await getArmedTabs();
  const armedIds = Object.keys(armed).map(Number);
  if (armedIds.length === 0) return;

  for (const tabId of armedIds) {
    try {
      const tab = await chrome.tabs.get(tabId);
      if (tab.windowId === newTab.windowId) {
        await addViolation(tabId, "new_tab_opened", `New tab opened (id ${newTab.id})`);
        const settings = await getSettings();
        if (settings.strictMode) {
          chrome.tabs.remove(newTab.id).catch(() => {});
          chrome.tabs.update(tabId, { active: true }).catch(() => {});
        }
      }
    } catch (e) {
      // ignore
    }
  }
});

// --- Cleanup when a tab closes ---
chrome.tabs.onRemoved.addListener(async (tabId) => {
  const armed = await getArmedTabs();
  if (armed[tabId]) {
    delete armed[tabId];
    await setArmedTabs(armed);
  }
});
