# Smart Auto Refresh Pro

A premium Chrome extension (Manifest V3) that automatically refreshes the
active tab on a **randomized** interval you control, with a glassmorphism
dark-mode UI, live countdown, and persistent settings.

---

## ✨ Features

- **Random interval refresh** — pick a Min and Max (seconds); a new random
  wait time is generated after every single refresh.
- **On/Off toggle** with a pulsing green "active" indicator.
- **Live status card** — mode, min/max time, live countdown, total refresh
  count.
- **Persistent settings** — survives popup close and full browser restarts
  (`chrome.storage.local`).
- **Only affects the active tab** you started it on — never touches your
  other tabs.
- **Validation** — min ≥ 5s, max ≤ 86,400s (24h), min can never exceed max.
- **Toast notifications** for start / stop / save actions.

---

## 📁 Project structure

```
smart-auto-refresh-pro/
├── manifest.json      # Manifest V3 config
├── background.js      # Service worker: alarms, scheduling, state, messaging
├── popup.html          # Popup markup
├── popup.css           # Glassmorphism dark theme + animations
├── popup.js            # Popup UI logic, validation, live countdown
├── icons/
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── README.md
```

---

## 🚀 Installation (Load Unpacked)

1. Download / unzip this folder somewhere on your computer.
2. Open Chrome and go to `chrome://extensions`.
3. Toggle on **Developer mode** (top-right corner).
4. Click **Load unpacked**.
5. Select the `smart-auto-refresh-pro` folder.
6. The extension icon appears in your toolbar — pin it for quick access.
7. Click the icon, set a Min/Max time, and flip the switch to start.

---

## 🧠 How each file works

### `manifest.json`
Declares the extension as Manifest V3, registers the background service
worker, the popup, icons, and the three permissions the extension needs:
`tabs` (to reload the active tab), `storage` (to persist settings), and
`alarms` (to schedule refreshes even while the popup is closed).

### `background.js`
The brain of the extension. It:
- Keeps the single source of truth for state (`isRunning`, `minSeconds`,
  `maxSeconds`, `nextRefreshAt`, `refreshCount`, `activeTabId`) in
  `chrome.storage.local`.
- Picks a random integer between Min and Max every cycle and schedules a
  `chrome.alarms` alarm to fire at that exact timestamp.
- On alarm fire, reloads **only** the tracked tab (`chrome.tabs.reload`),
  increments the refresh counter, then immediately schedules the next
  random interval — creating the repeating "random refresh" behavior.
- Restores the running state after a browser restart
  (`chrome.runtime.onStartup`) and auto-stops cleanly if the tracked tab is
  closed (`chrome.tabs.onRemoved`).
- Exposes a small message API (`GET_STATE`, `START`, `STOP`,
  `UPDATE_SETTINGS`) that `popup.js` calls.

### `popup.html`
The structural markup for the popup: header/brand, the power toggle card,
the Min/Max input card with inline validation, the live status card
(mode, counters, countdown bar), and a toast container.

### `popup.css`
All the visual design: the dark navy background (`#0F172A` → `#1E293B`),
indigo brand gradient (`#4F46E5` → `#6366F1`), semi-transparent
`backdrop-filter` glass cards with soft shadows and 16–20px rounded
corners, the animated switch, the pulsing "active" dot, the countdown
progress bar, and toast animations. Respects `prefers-reduced-motion`.

### `popup.js`
Pure UI logic — no scheduling happens here. It renders whatever state
`background.js` reports, validates Min/Max input as the user types,
sends `START` / `STOP` / `UPDATE_SETTINGS` messages, and runs a
1-second local `setInterval` purely to tick the *displayed* countdown
(the actual refresh is always driven by the background alarm, so the
countdown stays accurate even if you close and reopen the popup).

### `icons/`
Generated app icons (16 / 32 / 48 / 128px) using the brand's indigo
gradient with a white refresh-arrow glyph.

---

## ⚙️ Technical notes

- **Timing precision:** Chrome enforces a minimum alarm granularity for
  extensions installed from the Chrome Web Store (30 seconds in current
  Chrome versions). When loaded as an **unpacked** extension — exactly how
  this project is meant to be run — Chrome permits short, sub-30-second
  alarms, so the full 5s–86,400s range works as specified. If you ever
  publish this to the Web Store, very short intervals (under ~30s) may be
  rounded up by Chrome itself; this is a platform limitation, not a bug in
  this code.
- **Only the active tab is touched:** the tab is captured by ID the moment
  you flip the switch on, and only that tab is reloaded — switching tabs
  or opening new ones has no effect on other tabs.
- **No external dependencies:** vanilla HTML/CSS/JS only, no build step
  required.

---

## 🔒 Permissions used

| Permission | Why it's needed |
|---|---|
| `tabs` | To read the active tab and reload it |
| `storage` | To persist settings and run state locally |
| `alarms` | To schedule refreshes reliably from the service worker |

No data ever leaves your browser — everything is stored locally with
`chrome.storage.local`.

---

**Version:** 1.0.0
