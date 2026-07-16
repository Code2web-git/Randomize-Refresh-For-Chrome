/**
 * Smart Auto Refresh Pro — popup.js (Multi-Tab Enabled)
 * ---------------------------------------------------------------
 * Logic bound to the active tab only. No global clashing.
 * ------------------------------------------------------------- */

const MIN_ALLOWED = 5;
const MAX_ALLOWED = 86400;

const els = {
  activityDot: document.getElementById("activityDot"),
  toggleLabel: document.getElementById("toggleLabel"),
  toggleSub: document.getElementById("toggleSub"),
  powerSwitch: document.getElementById("powerSwitch"),
  minInput: document.getElementById("minInput"),
  maxInput: document.getElementById("maxInput"),
  fieldError: document.getElementById("fieldError"),
  saveBtn: document.getElementById("saveBtn"),
  statModeValue: document.getElementById("statModeValue"),
  statCountValue: document.getElementById("statCountValue"),
  statMinValue: document.getElementById("statMinValue"),
  statMaxValue: document.getElementById("statMaxValue"),
  countdownValue: document.getElementById("countdownValue"),
  countdownFill: document.getElementById("countdownFill"),
  countdownTarget: document.getElementById("countdownTarget"),
  toastHost: document.getElementById("toastHost"),
};

let latestState = null;
let tickHandle = null;
let currentTabId = null; // বর্তমান ওপেন থাকা ট্যাবের আইডি ট্র্যাক রাখবে

/* ------------------------------------------------------------------ */
/* Core Tab Detection                                                 */
/* ------------------------------------------------------------------ */

async function getActiveTabId() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ? tab.id : null;
}

/* ------------------------------------------------------------------ */
/* Messaging Helper                                                    */
/* ------------------------------------------------------------------ */

function sendMessage(message) {
  return new Promise((resolve) => {
    // প্রতিটা মেসেজের সাথে currentTabId যুক্ত করে দেওয়া হচ্ছে
    chrome.runtime.sendMessage({ ...message, tabId: currentTabId }, (response) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      resolve(response);
    });
  });
}

/* ------------------------------------------------------------------ */
/* Toast Notifications                                                 */
/* ------------------------------------------------------------------ */

function showToast(message, variant = "info") {
  const toast = document.createElement("div");
  toast.className = `toast toast--${variant}`;
  toast.innerHTML = `<span class="toast__dot"></span><span>${message}</span>`;
  els.toastHost.appendChild(toast);

  setTimeout(() => {
    toast.classList.add("is-leaving");
    toast.addEventListener("animationend", () => toast.remove(), { once: true });
  }, 2200);
}

/* ------------------------------------------------------------------ */
/* Validation & Formatting                                              */
/* ------------------------------------------------------------------ */

function validateRange(min, max) {
  if (Number.isNaN(min) || Number.isNaN(max)) {
    return "Please enter numeric values for both fields.";
  }
  if (min < MIN_ALLOWED) {
    return `Minimum time cannot be less than ${MIN_ALLOWED} seconds.`;
  }
  if (max > MAX_ALLOWED) {
    return `Maximum time cannot exceed ${MAX_ALLOWED.toLocaleString()} seconds (24 hours).`;
  }
  if (min > max) {
    return "Minimum time cannot be greater than maximum time.";
  }
  return null;
}

function setFieldError(message) {
  els.fieldError.textContent = message || "";
  els.fieldError.classList.toggle("is-visible", Boolean(message));
  els.minInput.classList.toggle("has-error", Boolean(message));
  els.maxInput.classList.toggle("has-error", Boolean(message));
}

function formatDuration(totalSeconds) {
  const s = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;

  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

function formatClockTime(timestamp) {
  const d = new Date(timestamp);
  return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function truncate(str, max) {
  if (!str) return "this tab";
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

/* ------------------------------------------------------------------ */
/* Rendering State                                                     */
/* ------------------------------------------------------------------ */

function renderState(state) {
  latestState = state;

  if (document.activeElement !== els.minInput) {
    els.minInput.value = state.minSeconds;
  }
  if (document.activeElement !== els.maxInput) {
    els.maxInput.value = state.maxSeconds;
  }

  els.powerSwitch.classList.toggle("is-on", state.isRunning);
  els.powerSwitch.setAttribute("aria-checked", String(state.isRunning));
  els.toggleLabel.textContent = state.isRunning
    ? "Auto refresh is on"
    : "Auto refresh is off";
  els.toggleSub.textContent = state.isRunning
    ? `Refreshing "${truncate(state.activeTabTitle, 28)}"`
    : "Set a range below, then switch it on";

  els.activityDot.classList.toggle("is-active", state.isRunning);

  els.statModeValue.textContent = state.isRunning ? "Running" : "Stopped";
  els.statModeValue.classList.toggle("is-running", state.isRunning);
  els.statModeValue.classList.toggle("is-stopped", !state.isRunning);
  els.statCountValue.textContent = state.refreshCount.toLocaleString();
  els.statMinValue.textContent = `${state.minSeconds}s`;
  els.statMaxValue.textContent = `${state.maxSeconds}s`;

  renderCountdown();
}

function renderCountdown() {
  if (!latestState) return;
  const { isRunning, nextRefreshAt, currentIntervalSeconds } = latestState;

  if (!isRunning || !nextRefreshAt) {
    els.countdownValue.textContent = "—";
    els.countdownFill.style.width = "0%";
    els.countdownTarget.textContent = "";
    return;
  }

  const remainingMs = nextRefreshAt - Date.now();
  const remainingSeconds = Math.max(0, remainingMs / 1000);

  els.countdownValue.textContent = formatDuration(remainingSeconds);
  els.countdownTarget.textContent = `Refreshing at ${formatClockTime(nextRefreshAt)}`;

  const total = currentIntervalSeconds || 1;
  const elapsedRatio = Math.min(1, Math.max(0, 1 - remainingSeconds / total));
  els.countdownFill.style.width = `${elapsedRatio * 100}%`;
}

/* ------------------------------------------------------------------ */
/* Countdown Ticking                                                   */
/* ------------------------------------------------------------------ */

function startTicking() {
  if (tickHandle) clearInterval(tickHandle);
  tickHandle = setInterval(() => {
    renderCountdown();
    if (
      latestState?.isRunning &&
      latestState?.nextRefreshAt &&
      Date.now() > latestState.nextRefreshAt + 400
    ) {
      refreshStateFromBackground();
    }
  }, 1000);
}

/* ------------------------------------------------------------------ */
/* User Actions                                                        */
/* ------------------------------------------------------------------ */

async function refreshStateFromBackground() {
  const response = await sendMessage({ type: "GET_STATE" });
  if (response?.ok) {
    renderState(response.state);
  }
}

async function handleToggle() {
  const wantsToStart = !els.powerSwitch.classList.contains("is-on");

  if (wantsToStart) {
    const min = Number(els.minInput.value);
    const max = Number(els.maxInput.value);
    const error = validateRange(min, max);
    if (error) {
      setFieldError(error);
      showToast(error, "danger");
      return;
    }
    setFieldError(null);

    await sendMessage({ type: "UPDATE_SETTINGS", payload: { minSeconds: min, maxSeconds: max } });
    const result = await sendMessage({ type: "START" });

    if (result?.ok) {
      renderState(result.state);
      showToast("Auto refresh started", "success");
    } else {
      showToast(result?.error || "Could not start auto refresh.", "danger");
    }
  } else {
    const result = await sendMessage({ type: "STOP" });
    if (result?.ok) {
      renderState(result.state);
      showToast("Auto refresh stopped", "info");
    }
  }
}

async function handleSave() {
  const min = Number(els.minInput.value);
  const max = Number(els.maxInput.value);
  const error = validateRange(min, max);

  if (error) {
    setFieldError(error);
    showToast(error, "danger");
    return;
  }

  setFieldError(null);
  const result = await sendMessage({
    type: "UPDATE_SETTINGS",
    payload: { minSeconds: min, maxSeconds: max },
  });

  if (result?.ok) {
    renderState(result.state);
    showToast("Settings saved", "success");
  }
}

function handleLiveValidation() {
  const min = Number(els.minInput.value);
  const max = Number(els.maxInput.value);
  if (els.minInput.value === "" || els.maxInput.value === "") {
    setFieldError(null);
    return;
  }
  const error = validateRange(min, max);
  setFieldError(error);
}

/* ------------------------------------------------------------------ */
/* Listeners & Initialisation                                          */
/* ------------------------------------------------------------------ */

els.powerSwitch.addEventListener("click", handleToggle);
els.saveBtn.addEventListener("click", handleSave);
els.minInput.addEventListener("input", handleLiveValidation);
els.maxInput.addEventListener("input", handleLiveValidation);

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local") {
    const targetKey = `tab_state_${currentTabId}`;
    if (changes[targetKey]) {
      renderState({ ...changes[targetKey].newValue });
    }
  }
});

(async function init() {
  currentTabId = await getActiveTabId();
  if (currentTabId) {
    const response = await sendMessage({ type: "GET_STATE" });
    if (response?.ok) {
      renderState(response.state);
    }
  }
  startTicking();
})();