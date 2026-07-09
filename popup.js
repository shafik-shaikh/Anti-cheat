const statusDot = document.getElementById("status-dot");
const statusText = document.getElementById("status-text");
const toggleBtn = document.getElementById("toggle-btn");
const violationCountEl = document.getElementById("violation-count");
const violationListEl = document.getElementById("violation-list");
const resetBtn = document.getElementById("reset-btn");
const optionsBtn = document.getElementById("options-btn");

let currentTabId = null;
let currentlyArmed = false;

function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function render(state) {
  currentlyArmed = state.armed;
  toggleBtn.disabled = false;
  statusDot.className = state.armed ? "armed" : "disarmed";
  statusText.textContent = state.armed ? "Protection active on this tab" : "Not monitoring this tab";
  toggleBtn.textContent = state.armed ? "Disarm this tab" : "Arm this tab";
  toggleBtn.className = state.armed ? "armed" : "disarmed";

  violationCountEl.textContent = state.violations.length;

  violationListEl.innerHTML = "";
  if (state.violations.length === 0) {
    violationListEl.innerHTML = '<li class="empty">No violations logged</li>';
  } else {
    [...state.violations].reverse().forEach((v) => {
      const li = document.createElement("li");
      li.innerHTML = `<span class="v-type">${v.type.replace(/_/g, " ")}</span><span class="v-time">${fmtTime(v.time)}</span><br>${v.detail || ""}`;
      violationListEl.appendChild(li);
    });
  }
}

function showUnavailable() {
  statusDot.className = "disarmed";
  statusText.textContent = "Not available on this page";
  toggleBtn.textContent = "Arm this tab";
  toggleBtn.className = "disarmed";
  toggleBtn.disabled = true;
  violationListEl.innerHTML =
    '<li class="empty">This page can\'t be monitored (chrome:// pages, the Web Store, PDFs, or tabs opened before the extension was loaded/reloaded). Reload the page and try again.</li>';
  violationCountEl.textContent = "0";
}

function refresh() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (!tabs[0]) return;
    currentTabId = tabs[0].id;
    chrome.runtime.sendMessage({ type: "GET_STATE", tabId: currentTabId }, (state) => {
      if (chrome.runtime.lastError) {
        showUnavailable();
        return;
      }
      if (state) render(state);
    });
  });
}

toggleBtn.addEventListener("click", () => {
  if (!currentTabId) return;
  const next = !currentlyArmed;
  // Injected directly (not messaged) so this call carries the click's user
  // gesture into the tab, letting requestFullscreen() succeed in the same
  // breath as arming — a runtime message loses that gesture standing.
  chrome.scripting.executeScript(
    {
      target: { tabId: currentTabId },
      func: (shouldArm) => {
        window.dispatchEvent(new CustomEvent("ac-guard-set-armed", { detail: { armed: shouldArm } }));
        if (shouldArm) {
          document.documentElement.requestFullscreen().catch(() => {});
        } else if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
      },
      args: [next],
    },
    () => {
      if (chrome.runtime.lastError) {
        showUnavailable();
        return;
      }
      refresh();
    }
  );
});

resetBtn.addEventListener("click", () => {
  if (!currentTabId) return;
  chrome.runtime.sendMessage({ type: "RESET_LOG", tabId: currentTabId }, () => {
    if (chrome.runtime.lastError) return;
    refresh();
  });
});

optionsBtn.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refresh();
