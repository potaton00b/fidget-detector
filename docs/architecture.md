# Architecture

## System overview

fidget-detector is three separate processes that communicate over WebSocket:

```
┌──────────────────────────────────────────────────────────────────┐
│  EmotiBit wearable                                               │
│  60 Hz accelerometer + gyroscope (fixed by hardware firmware)    │
└──────────────┬───────────────────────────────────────────────────┘
               │ UDP port 3132 (CSV sensor packets)
               ▼
┌──────────────────────────────────────────────────────────────────┐
│  emotibit-client  (Node.js)                                      │
│  - Discovers device on local network via UDP broadcast           │
│  - Parses CSV packets → multi-axis SensorBatch objects           │
│  - Buffers 1 second of samples before sending                    │
│  - Maintains TCP keepalive (port 3133) so device keeps streaming │
└──────────────┬───────────────────────────────────────────────────┘
               │ WebSocket  ws://localhost:8080/ws/ingest/{subject_id}
               ▼
┌──────────────────────────────────────────────────────────────────┐
│  backend  (Python / FastAPI, port 8080)                          │
│                                                                  │
│  Stage 1 — Feature processors                                    │
│  ├─ SMAProcessor        imu_acc  →  feature_sma                 │
│  ├─ DomFreqProcessor    imu_gyro →  feature_dom_freq_gyro       │
│  ├─ AccelGyroRatio      imu_acc + imu_gyro →  feature_agr       │
│  └─ RepetitionProcessor imu_gyro →  feature_repetition         │
│                                                                  │
│  Stage 2 — Classifier                                            │
│  └─ FidgetGateClassifier:                                        │
│     feature_sma + feature_dom_freq_gyro                         │
│     → classifier_window_verdict                                 │
│     → classifier_fidget_score                                   │
│     → classifier_fidget_state                                   │
│                                                                  │
│  All batches (raw + derived) broadcast to /ws/dashboard          │
│  Commands handled on /ws/control                                 │
└──────────────┬───────────────────────────────────────────────────┘
               │ WebSocket  ws://localhost:8080/ws/dashboard
               ▼
┌──────────────────────────────────────────────────────────────────┐
│  dashboard  (React / Vite, port 5173)                            │
│  - Writes incoming batches into ring buffers (2000 samples each) │
│  - uPlot renders every stream as a time-series panel             │
│  - Settings tab sends config_set to backend (JSON persisted)     │
│  - Replay tab loads + plays back recorded sessions               │
└──────────────────────────────────────────────────────────────────┘
```

---

## Network ports

| Port | Protocol | Who uses it | Purpose |
|------|----------|-------------|---------|
| 3131 | UDP | emotibit-client → EmotiBit | Discovery probes (HE) + connect command (EC) |
| 3132 | UDP | EmotiBit → emotibit-client | Sensor data stream (CSV) |
| 3133 | TCP | EmotiBit → emotibit-client | Keepalive / control channel |
| 8080 | TCP | emotibit-client + dashboard → backend | HTTP health check + all WebSockets |
| 5173 | TCP | Browser → dashboard dev server | Vite dev server (dashboard UI) |

---

## WebSocket endpoints

### `/ws/ingest/{subject_id}`
**Direction:** emotibit-client → backend (one connection per session)

Flow:
1. Client connects
2. Client sends `HandshakeMessage` (`{ type: "handshake", timezone_offset_hours: N }`)
3. Backend validates; if invalid, closes with code 4000
4. Client streams `SensorBatch` messages at ~1 Hz (each batch contains ~60 samples)
5. Backend routes each batch through the processor pipeline and records it

---

### `/ws/dashboard`
**Direction:** backend → dashboard (fan-out to all connected browsers)

Every `SensorBatch` that flows through the pipeline — raw IMU and every derived feature and classifier batch — is serialised to JSON and broadcast here. The dashboard is a passive receiver; it only sends keepalive pings that the backend drains silently.

Multiple browser tabs can all connect simultaneously. Dead connections are pruned automatically on the next send.

---

### `/ws/control`
**Direction:** bidirectional (dashboard ↔ backend)

Used for recording, replay, and config management. See [backend.md — control commands](backend.md#control-commands) for the full message reference.

---

## Data model: SensorBatch

Every piece of data in this system — raw IMU, derived features, classifier outputs — is a `SensorBatch`:

```json
{
  "type": "sensor_batch",
  "timezone_offset_hours": -5,
  "device_id": "emotibit",
  "sensor_type": "feature_sma",
  "timestamps_ms": [1000, 1040, 1080],
  "samples": [[1.02], [1.05], [0.99]]
}
```

`sensor_type` is a free string. The convention:

| Prefix | Source |
|--------|--------|
| `imu_acc`, `imu_gyro`, `imu_mag` | Raw hardware |
| `feature_*` | Stage 1 processors |
| `classifier_*` | Stage 2 classifiers |

`samples` is a 2D array: each row is one sample, each column is one channel. Accelerometer has 3 channels (x, y, z); most derived features have 1 channel.

---

## Component responsibilities

### emotibit-client

- **Owns** the hardware protocol (UDP discovery, CSV parsing, TCP keepalive)
- **Does not** do any signal processing
- **Outputs** raw SensorBatches: one batch per sensor type per second, each containing all samples collected during that second

### backend

- **Owns** all signal processing and classification logic
- **Does not** know about the EmotiBit protocol or hardware
- **Stateless per-batch** (processors maintain rolling windows as internal state, but process each batch independently)
- Business logic lives here so it can be ported to Spine or other platforms without touching the client or dashboard

### dashboard

- **Owns** visualization only
- Is a **dumb terminal**: it renders whatever sensor_types the backend sends, without any hardcoded knowledge of what those types mean
- Adding a new feature to the backend requires only adding a stream entry in `streams.ts` and a panel in `layout.ts` — no component code changes

---

## Process lifecycle (npm start)

The root `package.json` uses `concurrently` to start all three processes in one terminal:

```json
"start": "concurrently --names \"backend,client,dash\" --prefix-colors \"blue,green,magenta\"
  \"cd backend && uv run uvicorn server:app --port 8080\"
  \"cd emotibit-client && node client.js\"
  \"cd dashboard && npm run dev\""
```

- If the backend crashes, the client will try to reconnect every 0.5–5 s (exponential backoff)
- If the client crashes, the backend continues running; it will accept a new connection when the client restarts
- If the dashboard is closed and reopened, it reconnects and the ring buffers are empty (fresh state)

`Ctrl+C` kills all three.
