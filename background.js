/**
 * Smart Auto Refresh Pro — background.js (Multi-Tab Enabled)
 * ---------------------------------------------------------------
 * Manifest V3 service worker. Handles independent tab scheduling.
 * State structure in storage:
 * {
 *   "tab_state_<tabId>": { isRunning, minSeconds, maxSeconds, nextRefreshAt, currentIntervalSeconds, refreshCount, activeTabId, activeTabTitle }
 * }
 * ------------------------------------------------------------------- */

const DEFAULT_STATE = {
  isRunning: false,
  minSeconds: 20,
  maxSeconds: 60,
  nextRefreshAt: null, // epoch ms
  currentIntervalSeconds: null,
  refreshCount: 0,
  activeTabId: null,
  activeTabTitle: null,
};

/* ------------------------------------------------------------------ */
/* Storage Helpers                                                     */
/* ------------------------------------------------------------------ */

function getStorageKey(tabId) {
  return `tab_state_${tabId}`;
}

async function getTabState(tabId) {
  if (!tabId) return { ...DEFAULT_STATE };
  const key = getStorageKey(tabId);
  const stored = await chrome.storage.local.get(key);
  return { ...DEFAULT_STATE, ...(stored[key] || {}), activeTabId: tabId };
}

async function setTabState(tabId, patch) {
  if (!tabId) return;
  const current = await getTabState(tabId);
  const next = { ...current, ...patch };
  const key = getStorageKey(tabId);
  await chrome.storage.local.set({ [key]: next });
  return next;
}

async function removeTabState(tabId) {
  const key = getStorageKey(tabId);
  await chrome.storage.local.remove(key);
}

/* ------------------------------------------------------------------ */
/* Core Scheduling Logic                                               */
/* ------------------------------------------------------------------ */

function randomIntervalSeconds(min, max) {
  const lo = Math.ceil(min);
  const hi = Math.floor(max);
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

async function scheduleNextRefresh(tabId) {
  const state = await getTabState(tabId);
  const seconds = randomIntervalSeconds(state.minSeconds, state.maxSeconds);
  const nextRefreshAt = Date.now() + seconds * 1000;

  await setTabState(tabId, { currentIntervalSeconds: seconds, nextRefreshAt });

  const alarmName = `smartAutoRefresh:tick:${tabId}`;
  await chrome.alarms.clear(alarmName);
  chrome.alarms.create(alarmName, { when: nextRefreshAt });
}

async function startAutoRefresh(tabId) {
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (!tab) {
    return { ok: false, error: "No active tab found to refresh." };
  }

  await setTabState(tabId, {
    isRunning: true,
    activeTabId: tabId,
    activeTabTitle: tab.title || tab.url || "Active tab",
  });

  await scheduleNextRefresh(tabId);

  // Heartbeat helper specific for this tab
  const heartbeatName = `smartAutoRefresh:heartbeat:${tabId}`;
  chrome.alarms.create(heartbeatName, { periodInMinutes: 0.4 });

  return { ok: true, state: await getTabState(tabId) };
}

async function stopAutoRefresh(tabId) {
  const alarmName = `smartAutoRefresh:tick:${tabId}`;
  const heartbeatName = `smartAutoRefresh:heartbeat:${tabId}`;
  
  await chrome.alarms.clear(alarmName);
  await chrome.alarms.clear(heartbeatName);

  const state = await setTabState(tabId, {
    isRunning: false,
    nextRefreshAt: null,
    currentIntervalSeconds: null,
  });
  return { ok: true, state };
}

async function performRefresh(tabId) {
  const state = await getTabState(tabId);
  if (!state.isRunning) return;

  try {
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) {
      await stopAutoRefresh(tabId);
      await removeTabState(tabId);
      return;
    }

    await chrome.tabs.reload(tabId);
    await setTabState(tabId, { refreshCount: state.refreshCount + 1 });
  } catch (err) {
    console.error(`[Smart Auto Refresh Pro] Refresh failed for tab ${tabId}:`, err);
  }

  const latest = await getTabState(tabId);
  if (latest.isRunning) {
    await scheduleNextRefresh(tabId);
  }
}

/* ------------------------------------------------------------------ */
/* Alarm Listener                                                      */
/* ------------------------------------------------------------------ */

chrome.alarms.onAlarm.addListener((alarm) => {
  const parts = alarm.name.split(":");
  const type = parts[1]; // "tick" or "heartbeat"
  const tabId = parseInt(parts[2], 10);

  if (isNaN(tabId)) return;

  if (type === "tick") {
    performRefresh(tabId);
  } else if (type === "heartbeat") {
    getTabState(tabId).then((state) => {
      if (state.isRunning && state.nextRefreshAt && Date.now() >= state.nextRefreshAt) {
        performRefresh(tabId);
      }
    });
  }
});

/* ------------------------------------------------------------------ */
/* Tab Lifecycle Events                                                */
/* ------------------------------------------------------------------ */


chrome.tabs.onRemoved.addListener(async (tabId) => {
  await stopAutoRefresh(tabId);
  await removeTabState(tabId);
});

/* ------------------------------------------------------------------ */
/* Messaging Bridge                                                   */
/* ------------------------------------------------------------------ */

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    try {
      const tabId = message?.tabId;
      if (!tabId) {
        sendResponse({ ok: false, error: "Tab ID is required." });
        return;
      }

      switch (message?.type) {
        case "GET_STATE": {
          sendResponse({ ok: true, state: await getTabState(tabId) });
          break;
        }
        case "START": {
          const result = await startAutoRefresh(tabId);
          sendResponse(result);
          break;
        }
        case "STOP": {
          const result = await stopAutoRefresh(tabId);
          sendResponse(result);
          break;
        }
        case "UPDATE_SETTINGS": {
          const { minSeconds, maxSeconds } = message.payload || {};
          await setTabState(tabId, { minSeconds, maxSeconds });
          const state = await getTabState(tabId);
          if (state.isRunning) {
            await scheduleNextRefresh(tabId);
          }
          sendResponse({ ok: true, state: await getTabState(tabId) });
          break;
        }
        default:
          sendResponse({ ok: false, error: "Unknown message type." });
      }
    } catch (err) {
      sendResponse({ ok: false, error: String(err) });
    }
  })();
  return true;
});