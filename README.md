# GridWatch — Transformer Health Control Room Console

An installable (PWA) control-room dashboard for **continuous monitoring** of a
power transformer, built on top of the existing AI transformer failure
prediction system (Random Forest DGA classifier, Flask API on Render, ESP32 +
MQ‑2/MQ‑135 sensors publishing over MQTT/HiveMQ).

It runs entirely as static files — no build step, no server of your own to
host, so it deploys straight to **GitHub Pages** and installs like a native
app on a control-room PC, tablet, or phone.

---

## What's inside

```
transformer-monitor/
├── index.html            # the dashboard (single page)
├── manifest.json          # makes it installable (PWA)
├── service-worker.js      # offline app-shell caching
├── css/
│   └── style.css          # all styling (dark control-room theme)
├── js/
│   ├── config.js          # ← YOUR endpoints go here
│   └── app.js              # MQTT/demo pipeline, gauge, chart, log, install
├── icons/                 # app icons (already generated, ready to use)
└── README.md               # this file
```

## What it shows

| Panel | What it does |
|---|---|
| **Risk Index gauge** | A single composite 0–100 score (green → amber → red) combining the model's predicted fault class and confidence — the one number an operator glances at first. |
| **Fault classification** | Current predicted class (`Normal`, `Partial Discharge`, `Low Energy Discharge`, `Thermal Fault` — edit to match your model's actual labels) with a confidence bar. |
| **Dissolved gas concentrations** | Live H₂, CH₄, C₂H₂, C₂H₄, C₂H₆ readings as bars, each with a threshold marker. |
| **Trend chart** | Rolling line chart of the last N readings per gas. |
| **Hardware status** | Oil temperature, device ID, last-sync age, reading count — proof the field unit is alive. |
| **Event log** | Timestamped feed of connection events and fault signatures, colour-coded by severity. |
| **Install button** | Native "Add to Home Screen" / "Install App" prompt, plus offline app-shell caching via the service worker. |

It ships in **demo mode** by default — it simulates realistic sensor drift
and fault scenarios locally in the browser, so it looks and behaves exactly
like the live system even with no hardware connected. That's what you'll see
the moment you open it, which makes it safe to demo to a mentor or jury
without depending on Wi‑Fi/hardware in the room.

---

## Step 1 — Point it at your real system

Open `js/config.js` and fill in:

1. **`MQTT_BROKER_URL`** — your HiveMQ Cloud **WebSocket** URL (not the plain
   TCP one). It looks like:
   `wss://<cluster-id>.s1.eu.hivemq.cloud:8884/mqtt`
   Find it in the HiveMQ Cloud console → your cluster → **Connection details**.
2. **`MQTT_USERNAME`** / **`MQTT_PASSWORD`** — the credentials you created
   for that cluster.
3. **`MQTT_TOPIC`** — the topic your ESP32 publishes to. The dashboard
   expects a JSON payload like:
   ```json
   { "h2": 120, "ch4": 45, "c2h2": 3, "c2h4": 60, "c2h6": 20,
     "oil_temp_c": 42.5, "device_id": "esp32-01" }
   ```
   If your ESP32 publishes different key names, either rename them on the
   device side or adjust the `reading[g.key]` lookups in `js/app.js`.
4. **`PREDICTION_API_URL`** — your Flask `/predict` endpoint on Render
   (the same one your Random Forest classifier already serves from). The
   dashboard `POST`s each new reading there and expects back:
   ```json
   { "class": "normal", "confidence": 0.93 }
   ```
   `class` must be one of the `id`s listed in `CONFIG.FAULT_CLASSES` — edit
   that list in `config.js` if your model's labels differ.
5. Set **`DEMO_MODE: false`**.

That's it — no other file needs to change to go live.

### CORS note

Your Flask API needs to allow requests from your GitHub Pages origin
(`https://<username>.github.io`). If you haven't already, add
[`flask-cors`](https://flask-cors.readthedocs.io/) to the Render app:

```python
from flask_cors import CORS
CORS(app, origins=["https://<username>.github.io"])
```

---

## Step 2 — Run it locally first (optional but recommended)

Browsers block service workers and some MQTT/PWA features on `file://`
pages, so serve the folder over local HTTP:

```bash
cd transformer-monitor
python3 -m http.server 8000
```

Then open `http://localhost:8000`. You should see the demo dashboard
animating immediately. Switch `DEMO_MODE` to `false` and refresh to test the
live path once your endpoints are filled in.

---

## Step 3 — Push it to GitHub

```bash
cd transformer-monitor
git init
git add .
git commit -m "GridWatch: transformer control-room monitoring PWA"
git branch -M main
git remote add origin https://github.com/<username>/<repo-name>.git
git push -u origin main
```

(If you're adding this into your existing `transformer-failure-prediction`
repo instead of a new one, just copy this folder in as a subfolder or at the
repo root — either works, just adjust the Pages source path in the next
step.)

---

## Step 4 — Deploy with GitHub Pages (get your link)

1. On GitHub, open the repo → **Settings → Pages**.
2. Under **Source**, choose **Deploy from a branch**.
3. Branch: `main`, folder: `/ (root)` — or `/transformer-monitor` if you
   nested it inside another repo. Save.
4. Wait ~1 minute, then your app is live at:
   ```
   https://<username>.github.io/<repo-name>/
   ```
   (matching the pattern you already used for Alert Cabin at
   `karthicks721.github.io/alertcabin/`.)

GitHub Pages serves everything over HTTPS by default, which is required for
both the service worker and the install prompt to work.

---

## Step 5 — Install it in the control room

Open the deployed link in Chrome/Edge (desktop or Android):

- **Desktop:** an install icon appears in the address bar, or use the
  in-app **"Install App"** button top-right / the install toast at the
  bottom of the screen.
- **Android:** Chrome shows an "Add to Home screen" banner, or use the same
  in-app button.
- **iOS Safari:** PWAs install via **Share → Add to Home Screen** (Apple
  doesn't support the automatic install prompt — the meta tags in
  `index.html` are already set up for this path).

Once installed, it opens in its own window without browser chrome, and the
service worker keeps the last-loaded shell available if the network briefly
drops — ideal for a control-room screen that stays open all day.

---

## Customising

- **Colours / branding:** all design tokens are CSS variables at the top of
  `css/style.css` (`:root { ... }`) — change once, applies everywhere.
- **Gas thresholds / max scale:** `CONFIG.GASES` in `config.js`.
- **Fault classes / colours:** `CONFIG.FAULT_CLASSES` in `config.js`.
- **Icon:** regenerate from `icons/icon-source.svg` /
  `icons/icon-maskable-source.svg` with any SVG-to-PNG tool if you want a
  different mark.
- **Poll rate / chart history length:** `POLL_INTERVAL_MS` and
  `HISTORY_POINTS` in `config.js`.

## Notes for your review / jury walkthrough

- The **Risk Index gauge** is the signature piece — it's a single composite
  score so a non-technical juror can read transformer state at a glance,
  while the gas panel and fault tag give the technical detail underneath.
- Demo mode's scenario simulator doesn't just add random noise — it eases
  values toward one of four realistic DGA profiles (Normal / Partial
  Discharge / Low Energy Discharge / Thermal Fault) over several readings,
  so a live demo actually shows a believable fault developing and the gauge
  sweeping in response.
- Everything is a static file — you can explain the architecture as:
  **ESP32 sensors → MQTT (HiveMQ) → browser dashboard**, with the browser
  separately calling your **Flask/Random Forest API on Render** for the
  classification, all wired together client-side with no extra backend to
  maintain.
