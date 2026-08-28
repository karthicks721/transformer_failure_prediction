/* ==========================================================================
   GridWatch — Configuration
   --------------------------------------------------------------------------
   Fill this in with your real deployment details to go live. Everything
   here has a working DEMO fallback, so the dashboard runs perfectly with
   zero setup — flip DEMO_MODE to false once your endpoints are ready.
   ========================================================================== */

const CONFIG = {
  // Set to false once MQTT_BROKER + PREDICTION_API below are real and reachable.
  // In demo mode the app simulates ESP32 sensor readings and a model
  // prediction locally, entirely in the browser — good for reviews/juries
  // when hardware isn't physically present.
  DEMO_MODE: true,

  // ---- MQTT (HiveMQ Cloud) ----
  // Use the WebSocket port (usually 8884) and the wss:// scheme — plain
  // mqtt:// TCP will not work from a browser.
  // Example: "wss://<your-cluster-id>.s1.eu.hivemq.cloud:8884/mqtt"
  MQTT_BROKER_URL: "wss://YOUR_CLUSTER_ID.s1.eu.hivemq.cloud:8884/mqtt",
  MQTT_USERNAME: "YOUR_HIVEMQ_USERNAME",
  MQTT_PASSWORD: "YOUR_HIVEMQ_PASSWORD",

  // Topic your ESP32 publishes gas-sensor readings to.
  MQTT_TOPIC: "transformer/sensor/data",

  // Expected JSON payload on that topic, all values in ppm unless noted:
  // { "h2": 120, "ch4": 45, "c2h2": 3, "c2h4": 60, "c2h6": 20,
  //   "oil_temp_c": 42.5, "device_id": "esp32-01" }

  // ---- Prediction API (your Flask app on Render) ----
  // The existing /predict endpoint from the transformer-failure-prediction
  // Flask service. Include the full path.
  PREDICTION_API_URL: "https://YOUR-RENDER-APP.onrender.com/predict",

  // ---- Behaviour ----
  POLL_INTERVAL_MS: 4000,       // how often a new reading is processed
  HISTORY_POINTS: 30,           // points kept on the trend chart
  RECONNECT_DELAY_MS: 5000,     // MQTT reconnect backoff

  // ---- Fault classes (must match your model's label order) ----
  FAULT_CLASSES: [
    { id: "normal", label: "Normal",              color: "green" },
    { id: "pd",     label: "Partial Discharge",   color: "cyan"  },
    { id: "d1",     label: "Low Energy Discharge",color: "amber" },
    { id: "t",      label: "Thermal Fault",       color: "red"   }
  ],

  // ---- DGA key gases shown on the dashboard, with safe/alert thresholds
  // (IEEE C57.104 style indicative ppm limits — adjust to your model's
  // training data / site standard) ----
  GASES: [
    { key: "h2",   name: "H\u2082",   full: "Hydrogen",       max: 200, threshold: 100 },
    { key: "ch4",  name: "CH\u2084",  full: "Methane",        max: 150, threshold: 75  },
    { key: "c2h2", name: "C\u2082H\u2082", full: "Acetylene",      max: 35,  threshold: 5   },
    { key: "c2h4", name: "C\u2082H\u2084", full: "Ethylene",       max: 150, threshold: 60  },
    { key: "c2h6", name: "C\u2082H\u2086", full: "Ethane",         max: 100, threshold: 50  }
  ]
};
