// sha256("304") — the extension ships armed with this PIN by default; change it below.
const DEFAULT_PIN_HASH = "d874e4e4a5df21173b0f83e313151f813bea4f488686efe670ae47f87c177595";
const DEFAULTS = { protectedPatterns: [], strictMode: false, supervisorPinHash: DEFAULT_PIN_HASH };

const patternListEl = document.getElementById("pattern-list");
const patternInput = document.getElementById("pattern-input");
const addPatternBtn = document.getElementById("add-pattern-btn");
const strictModeEl = document.getElementById("strict-mode");
const saveBtn = document.getElementById("save-btn");
const saveStatus = document.getElementById("save-status");
const pinInput = document.getElementById("pin-input");
const savePinBtn = document.getElementById("save-pin-btn");
const pinStatus = document.getElementById("pin-status");

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

savePinBtn.addEventListener("click", async () => {
  const pin = pinInput.value;
  if (!pin) {
    pinStatus.textContent = "Enter a PIN first.";
    return;
  }
  const hash = await sha256Hex(pin);
  chrome.storage.sync.set({ supervisorPinHash: hash }, () => {
    pinInput.value = "";
    pinStatus.textContent = "PIN saved ✓ — Shift+F2 will now prompt for it.";
    setTimeout(() => (pinStatus.textContent = ""), 4000);
  });
});

let patterns = [];

function renderPatterns() {
  patternListEl.innerHTML = "";
  if (patterns.length === 0) {
    patternListEl.innerHTML = '<li style="color:#999;font-family:inherit;">No patterns yet — arm manually via the toolbar popup.</li>';
    return;
  }
  patterns.forEach((p, idx) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>${p}</span><button data-idx="${idx}">Remove</button>`;
    patternListEl.appendChild(li);
  });
  patternListEl.querySelectorAll("button[data-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      patterns.splice(Number(btn.dataset.idx), 1);
      renderPatterns();
    });
  });
}

addPatternBtn.addEventListener("click", () => {
  const val = patternInput.value.trim();
  if (!val) return;
  patterns.push(val);
  patternInput.value = "";
  renderPatterns();
});

patternInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") addPatternBtn.click();
});

saveBtn.addEventListener("click", () => {
  const settings = {
    protectedPatterns: patterns,
    strictMode: strictModeEl.checked,
  };
  chrome.storage.sync.set(settings, () => {
    saveStatus.textContent = "Saved ✓";
    setTimeout(() => (saveStatus.textContent = ""), 2000);
  });
});

chrome.storage.sync.get(DEFAULTS, (stored) => {
  patterns = stored.protectedPatterns || [];
  strictModeEl.checked = !!stored.strictMode;
  renderPatterns();
});
