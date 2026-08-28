/* ==========================================================================
   GridWatch — Application logic
   Sections:
     1. Small DOM helpers + clock
     2. Static UI build (gas rows, legend, chart)
     3. Data pipeline: MQTT (live) or simulator (demo) -> prediction -> render
     4. Gauge / fault-tag / gas-bar / log renderers
     5. PWA install prompt + service worker registration
   ========================================================================== */

(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);

  const COLOR = {
    cyan:  '#3ADCC8',
    amber: '#F5A623',
    red:   '#FF5B5B',
    green: '#37D399',
    blue:  '#5B8DEF',
    faint: '#4C5A7A'
  };

  const state = {
    history: [],          // { t, gases:{...}, risk, classId }
    readingCount: 0,
    lastSyncAt: null,
    mqttClient: null,
    chart: null
  };

  /* ------------------------------------------------------------------ *
   * 1. Clock
   * ------------------------------------------------------------------ */
  function tickClock() {
    const now = new Date();
    $('clock-time').textContent = now.toLocaleTimeString('en-GB', { hour12: false });
    $('clock-date').textContent = now.toLocaleDateString('en-US', {
      weekday: 'short', day: '2-digit', month: 'short', year: 'numeric'
    });
    if (state.lastSyncAt) {
      const secs = Math.max(0, Math.round((Date.now() - state.lastSyncAt) / 1000));
      $('hw-sync').textContent = secs < 1 ? 'just now' : `${secs}s ago`;
    }
  }
  setInterval(tickClock, 1000);
  tickClock();

  /* ------------------------------------------------------------------ *
   * 2. Static UI build
   * ------------------------------------------------------------------ */
  function buildGasRows() {
    const wrap = $('gas-grid');
    wrap.innerHTML = '';
    CONFIG.GASES.forEach((g) => {
      const row = document.createElement('div');
      row.className = 'gas-row';
      row.innerHTML = `
        <div class="gas-name">${g.name}<small>${g.full}</small></div>
        <div class="gas-bar-track">
          <div class="gas-bar-threshold" style="left:${(g.threshold / g.max) * 100}%"></div>
          <div class="gas-bar-fill" id="gasfill-${g.key}"></div>
        </div>
        <div class="gas-value"><span id="gasval-${g.key}">—</span><small> ppm</small></div>
      `;
      wrap.appendChild(row);
    });
  }

  function buildLegend() {
    const wrap = $('class-legend');
    wrap.innerHTML = '';
    CONFIG.FAULT_CLASSES.forEach((c) => {
      const item = document.createElement('div');
      item.className = 'item';
      item.innerHTML = `<span class="dot" style="background:${COLOR[c.color]};box-shadow:0 0 6px ${COLOR[c.color]}"></span>${c.label}`;
      wrap.appendChild(item);
    });
  }

  const GAS_CHART_COLORS = { h2: COLOR.cyan, ch4: COLOR.blue, c2h2: COLOR.red, c2h4: COLOR.amber, c2h6: COLOR.green };

  function buildChart() {
    const ctx = $('trend-chart').getContext('2d');
    const datasets = CONFIG.GASES.map((g) => ({
      label: g.name,
      data: [],
      borderColor: GAS_CHART_COLORS[g.key] || COLOR.faint,
      backgroundColor: 'transparent',
      borderWidth: 2,
      pointRadius: 0,
      tension: 0.35
    }));

    state.chart = new Chart(ctx, {
      type: 'line',
      data: { labels: [], datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 400 },
        interaction: { mode: 'nearest', intersect: false },
        plugins: { legend: { display: false }, tooltip: { enabled: true } },
        scales: {
          x: { ticks: { color: '#4C5A7A', font: { family: 'JetBrains Mono', size: 9 }, maxRotation: 0 }, grid: { color: 'rgba(34,48,80,0.4)' } },
          y: { ticks: { color: '#4C5A7A', font: { family: 'JetBrains Mono', size: 9 } }, grid: { color: 'rgba(34,48,80,0.4)' }, beginAtZero: true }
        }
      }
    });

    const legendWrap = $('chart-legend');
    legendWrap.innerHTML = '';
    CONFIG.GASES.forEach((g) => {
      const chip = document.createElement('div');
      chip.className = 'legend-chip';
      chip.innerHTML = `<span class="legend-swatch" style="background:${GAS_CHART_COLORS[g.key]}"></span>${g.full}`;
      legendWrap.appendChild(chip);
    });
  }

  /* ------------------------------------------------------------------ *
   * 3. Data pipeline
   * ------------------------------------------------------------------ */
  function setDot(id, mode) {
    const el = $(id);
    el.className = 'dot' + (mode ? ' ' + mode : '');
  }

  function startPipeline() {
    if (CONFIG.DEMO_MODE) {
      $('demo-banner').hidden = false;
      startSimulator();
    } else {
      $('demo-banner').hidden = true;
      connectMqtt();
    }
  }

  // ---- Live MQTT path ----
  function connectMqtt() {
    try {
      const client = mqtt.connect(CONFIG.MQTT_BROKER_URL, {
        username: CONFIG.MQTT_USERNAME,
        password: CONFIG.MQTT_PASSWORD,
        reconnectPeriod: CONFIG.RECONNECT_DELAY_MS
      });
      state.mqttClient = client;

      client.on('connect', () => {
        setDot('dot-mqtt', 'live');
        addLogEntry('MQTT broker connected.', 'info');
        client.subscribe(CONFIG.MQTT_TOPIC);
      });
      client.on('reconnect', () => setDot('dot-mqtt', 'warn'));
      client.on('close', () => setDot('dot-mqtt', 'down'));
      client.on('error', (err) => {
        setDot('dot-mqtt', 'down');
        addLogEntry(`MQTT error: ${err.message || err}`, 'crit');
      });

      client.on('message', (topic, payload) => {
        setDot('dot-esp', 'live');
        try {
          const data = JSON.parse(payload.toString());
          handleNewReading(data);
        } catch (e) {
          addLogEntry('Received malformed sensor payload.', 'warn');
        }
      });
    } catch (e) {
      setDot('dot-mqtt', 'down');
      addLogEntry('Could not initialise MQTT client — check config.js.', 'crit');
    }
  }

  async function getPrediction(reading) {
    const res = await fetch(CONFIG.PREDICTION_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(reading)
    });
    if (!res.ok) throw new Error(`API responded ${res.status}`);
    const data = await res.json();
    // Expected shape: { class: "normal"|"pd"|"d1"|"t", confidence: 0-1, risk?: 0-100 }
    setDot('dot-api', 'live');
    return data;
  }

  // ---- Demo simulator path ----
  const SCENARIOS = {
    normal: { classId: 'normal', targets: { h2: 20, ch4: 15, c2h2: 0.5, c2h4: 15, c2h6: 10 }, risk: [3, 18], temp: [36, 45] },
    pd:     { classId: 'pd',     targets: { h2: 80, ch4: 30, c2h2: 2,   c2h4: 20, c2h6: 15 }, risk: [25, 42], temp: [40, 50] },
    d1:     { classId: 'd1',     targets: { h2: 150, ch4: 90, c2h2: 15, c2h4: 70, c2h6: 40 }, risk: [45, 68], temp: [46, 58] },
    t:      { classId: 't',      targets: { h2: 60, ch4: 130, c2h2: 2,  c2h4: 140, c2h6: 85 }, risk: [68, 92], temp: [58, 74] }
  };
  const SCENARIO_WEIGHTS = [['normal', 0.68], ['pd', 0.14], ['d1', 0.11], ['t', 0.07]];

  let simGases = { h2: 18, ch4: 14, c2h2: 0.3, c2h4: 13, c2h6: 9 };
  let simScenarioKey = 'normal';
  let simTicksToSwitch = 8;

  function pickScenario() {
    const r = Math.random();
    let acc = 0;
    for (const [key, w] of SCENARIO_WEIGHTS) {
      acc += w;
      if (r <= acc) return key;
    }
    return 'normal';
  }

  function simulateStep() {
    simTicksToSwitch -= 1;
    if (simTicksToSwitch <= 0) {
      simScenarioKey = pickScenario();
      simTicksToSwitch = 6 + Math.floor(Math.random() * 8);
      if (simScenarioKey !== 'normal') {
        addLogEntry(`Sensor drift detected — trending toward ${SCENARIOS[simScenarioKey].classId.toUpperCase()} profile.`, 'warn');
      }
    }
    const scenario = SCENARIOS[simScenarioKey];

    // ease current gas values ~25% toward scenario targets + small noise
    Object.keys(simGases).forEach((k) => {
      const target = scenario.targets[k];
      const noise = (Math.random() - 0.5) * target * 0.08;
      simGases[k] = Math.max(0, simGases[k] + (target - simGases[k]) * 0.25 + noise);
    });

    const [rMin, rMax] = scenario.risk;
    const risk = rMin + Math.random() * (rMax - rMin);
    const [tMin, tMax] = scenario.temp;
    const oilTemp = tMin + Math.random() * (tMax - tMin);
    const confidence = 0.80 + Math.random() * 0.19;

    return {
      h2: simGases.h2, ch4: simGases.ch4, c2h2: simGases.c2h2,
      c2h4: simGases.c2h4, c2h6: simGases.c2h6,
      oil_temp_c: oilTemp,
      device_id: 'esp32-01 (demo)',
      __demoPrediction: { class: scenario.classId, confidence, risk }
    };
  }

  function startSimulator() {
    setDot('dot-mqtt', 'live');
    setDot('dot-esp', 'live');
    setDot('dot-api', 'live');
    addLogEntry('Demo simulator started — generating synthetic DGA readings.', 'info');
    handleNewReading(simulateStep());
    setInterval(() => handleNewReading(simulateStep()), CONFIG.POLL_INTERVAL_MS);
  }

  // ---- Shared handling of a new reading, live or simulated ----
  async function handleNewReading(reading) {
    state.readingCount += 1;
    state.lastSyncAt = Date.now();
    $('hw-count').textContent = state.readingCount;
    $('hw-device').textContent = reading.device_id || '—';
    $('hw-temp').textContent = reading.oil_temp_c != null ? reading.oil_temp_c.toFixed(1) : '—';

    updateGasBars(reading);
    pushChartPoint(reading);

    let predicted;
    try {
      predicted = reading.__demoPrediction || await getPrediction(reading);
    } catch (e) {
      setDot('dot-api', 'down');
      addLogEntry(`Prediction API unreachable: ${e.message}`, 'crit');
      return;
    }

    const classObj = CONFIG.FAULT_CLASSES.find((c) => c.id === predicted.class) || CONFIG.FAULT_CLASSES[0];
    const risk = predicted.risk != null ? predicted.risk : Math.round(predicted.confidence * 100);
    updateGauge(risk, classObj);
    updateFaultTag(classObj, predicted.confidence);

    if (classObj.id !== 'normal' && Math.random() < 0.5) {
      addLogEntry(`${classObj.label} signature — confidence ${(predicted.confidence * 100).toFixed(0)}%.`,
        classObj.id === 't' || classObj.id === 'd1' ? 'crit' : 'warn');
    }
  }

  /* ------------------------------------------------------------------ *
   * 4. Renderers
   * ------------------------------------------------------------------ */
  function updateGasBars(reading) {
    CONFIG.GASES.forEach((g) => {
      const val = reading[g.key];
      if (val == null) return;
      const pct = Math.min(100, (val / g.max) * 100);
      const fill = $(`gasfill-${g.key}`);
      fill.style.width = pct + '%';
      fill.style.background = val >= g.threshold ? COLOR.amber : COLOR.cyan;
      $(`gasval-${g.key}`).textContent = val.toFixed(1);
    });
  }

  function pushChartPoint(reading) {
    const label = new Date().toLocaleTimeString('en-GB', { hour12: false, minute: '2-digit', second: '2-digit' });
    const { labels, datasets } = state.chart.data;
    labels.push(label);
    CONFIG.GASES.forEach((g, i) => datasets[i].data.push(reading[g.key] ?? null));
    if (labels.length > CONFIG.HISTORY_POINTS) {
      labels.shift();
      datasets.forEach((d) => d.data.shift());
    }
    state.chart.update('none');
  }

  function updateGauge(value, classObj) {
    value = Math.max(0, Math.min(100, value));
    const angle = 180 - value * 1.8; // 180deg at value 0, 0deg at value 100
    const rad = angle * Math.PI / 180;
    const cx = 150, cy = 160, len = 105;
    const x2 = cx + len * Math.cos(rad);
    const y2 = cy - len * Math.sin(rad);
    const needle = $('gauge-needle');
    needle.setAttribute('x2', x2.toFixed(1));
    needle.setAttribute('y2', y2.toFixed(1));

    const valEl = $('gauge-value');
    valEl.textContent = Math.round(value);
    valEl.style.color = value < 30 ? COLOR.green : value < 65 ? COLOR.amber : COLOR.red;
    $('gauge-updated').textContent = 'live';
  }

  function updateFaultTag(classObj, confidence) {
    const tag = $('fault-tag');
    const color = COLOR[classObj.color] || COLOR.faint;
    tag.style.borderColor = color;
    tag.style.color = color;
    tag.style.background = color + '22';
    $('fault-dot').style.background = color;
    $('fault-dot').style.boxShadow = `0 0 6px ${color}`;
    $('fault-label').textContent = classObj.label;

    const pct = Math.round(confidence * 100);
    $('conf-fill').style.width = pct + '%';
    $('conf-fill').style.background = color;
    $('conf-num').textContent = pct + '%';
  }

  function addLogEntry(message, severity = 'info') {
    const list = $('log-list');
    const item = document.createElement('div');
    item.className = `log-item ${severity}`;
    const time = new Date().toLocaleTimeString('en-GB', { hour12: false });
    item.innerHTML = `<div class="bar"></div><div><div class="msg">${message}</div><div class="meta">${time}</div></div>`;
    list.prepend(item);
    while (list.children.length > 40) list.removeChild(list.lastChild);
  }

  /* ------------------------------------------------------------------ *
   * 5. PWA install prompt + service worker
   * ------------------------------------------------------------------ */
  let deferredPrompt = null;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    $('install-btn').hidden = false;
    setTimeout(() => $('install-toast').classList.add('show'), 1200);
  });

  async function triggerInstall() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    $('install-btn').hidden = true;
    $('install-toast').classList.remove('show');
  }

  $('install-btn').addEventListener('click', triggerInstall);
  $('toast-install-btn').addEventListener('click', triggerInstall);
  $('toast-dismiss-btn').addEventListener('click', () => $('install-toast').classList.remove('show'));

  window.addEventListener('appinstalled', () => {
    $('install-btn').hidden = true;
    $('install-toast').classList.remove('show');
    addLogEntry('GridWatch installed to this device.', 'info');
  });

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('service-worker.js').catch(() => {
        addLogEntry('Service worker registration failed (offline mode unavailable).', 'warn');
      });
    });
  }

  /* ------------------------------------------------------------------ *
   * Boot
   * ------------------------------------------------------------------ */
  buildGasRows();
  buildLegend();
  buildChart();
  startPipeline();
})();
