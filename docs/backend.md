# Backend reference

## Overview

The backend is a Python 3.11+ FastAPI application at `backend/server.py`. It runs on **port 8080** and is the only process that does signal processing — both the dashboard and emotibit-client are data I/O only.

Start command (handled automatically by `npm start`):
```bash
cd backend && uv run uvicorn server:app --port 8080
```

---

## Directory structure

```
backend/
├── server.py                 # Main app, WebSocket endpoints, pipeline
├── schemas.py                # Pydantic models
├── source_manager.py         # live / replay mode switch
├── recorder.py               # JSONL recording
├── replay.py                 # Recording playback
├── pyproject.toml            # Python dependencies
├── recordings/               # Saved JSONL recordings + .meta.json sidecars
│
├── processors/               # Stage 1: raw IMU → features
│   ├── base.py               # Processor protocol (duck-typed)
│   ├── registry.py           # Active processor list
│   ├── sma.py
│   ├── dom_freq.py
│   ├── accel_gyro_ratio.py
│   └── repetition.py
│
└── classifier/               # Stage 2: features → verdict / score / state
    ├── __init__.py
    ├── config.py             # 10 tunables + JSON persistence
    ├── registry.py           # Active classifier list
    ├── fidget_gate.py        # FidgetGateClassifier
    └── config.json           # Runtime-written, not committed
```

---

## Schemas

All data in the system is a `SensorBatch`:

```python
class SensorBatch(BaseModel):
    type: Literal["sensor_batch"]
    timezone_offset_hours: int          # -12 to +14
    device_id: str                      # non-empty
    sensor_type: str                    # e.g. "imu_acc", "feature_sma"
    timestamps_ms: list[int]            # >= 0, one per sample
    samples: list[list[float]]          # 2D: [n_samples][n_channels]
```

Other models:

```python
class HandshakeMessage(BaseModel):
    type: Literal["handshake"]
    timezone_offset_hours: int          # -12 to +14

class SyncPairMessage(BaseModel):
    type: Literal["sync_pair"]
    timezone_offset_hours: int
    device_id: str
    phone_ts: int                       # client-side unix ms
    device_ts: int                      # device-side ms-since-boot
    round_trip_ms: int                  # >= 0
```

---

## WebSocket endpoints

### `GET /`
Health check. Returns `{"status": "ok", "service": "fidget-detector"}`.

---

### `WS /ws/ingest/{subject_id}`
Receives data from the emotibit-client.

**Connection flow:**
1. Accept connection
2. Await first message → validate as `HandshakeMessage`
3. On failure: close with code 4000
4. Loop: await messages, dispatch by `msg.type`

**Message types handled:**

`sensor_batch` — validated, logged, recorded, pipelined:
```python
await _run_pipeline(batch, raw_json)
```

`sync_pair` — validated and logged at DEBUG level (no further action).

**Live-mode gate:** If `source_manager.get_mode() != "live"`, incoming sensor batches are silently dropped (replay is active).

---

### `WS /ws/dashboard`
Receives all batches (raw + derived) broadcast by the pipeline.

Dashboard clients only send keepalive pings; the server drains these without action. Dead connections are pruned on the next send attempt.

---

### `WS /ws/control`
Bidirectional command channel. Receives JSON objects, dispatches to `_handle_control()`, sends response back to the originating client. Some commands also `_broadcast_control()` to all control clients.

---

## Control commands

All messages are JSON. `type` field determines dispatch.

### Recording

| `type` | Args | Response | Effect |
|--------|------|----------|--------|
| `recorder_start` | — | `{type:"recorder_started", recording_id:"20240410_142530"}` | Begin new JSONL file |
| `recorder_stop` | — | `{type:"recorder_stopped", id, started_at, stopped_at, duration_ms, label, notes, sample_counts}` | Flush and close file |
| `recorder_annotate` | `recording_id`, `label`, `notes` | `{type:"ok"}` | Update `.meta.json` sidecar |
| `recordings_list` | — | `{type:"recordings_list", recordings:[...]}` | List all recordings |

### Replay

| `type` | Args | Response | Broadcast to all control clients |
|--------|------|----------|----------------------------------|
| `replay_load` | `recording_id` | replay_status | `{type:"source_reset"}` |
| `replay_play` | — | `{type:"ok"}` | replay_status |
| `replay_pause` | — | `{type:"ok"}` | replay_status |
| `replay_restart` | — | `{type:"ok"}` | replay_status |
| `replay_stop` | — | `{type:"ok"}` | replay_status |

`replay_status` shape:
```json
{
  "type": "replay_status",
  "recording_id": "20240410_142530",
  "playing": true,
  "paused": false,
  "position_ms": 12345,
  "duration_ms": 57145
}
```

### Mode

| `type` | Args | Response | Broadcast |
|--------|------|----------|-----------|
| `mode_set` | `mode: "live"` or `"replay"` | `{type:"ok"}` | `{type:"source_reset"}` |

### Config (classifier tunables)

| `type` | Args | Response | Broadcast |
|--------|------|----------|-----------|
| `config_get` | — | `{type:"config", schema:[...], values:{...}}` | — |
| `config_set` | `key`, `value` | `{type:"ok"}` or `{type:"error", message:...}` | `{type:"config_updated", key, value}` |

`schema` is a list of tunable metadata objects (see `classifier/config.py`). `values` is a dict of current values keyed by `key`.

---

## Pipeline: `_run_pipeline`

```python
async def _run_pipeline(batch: SensorBatch, raw_json: str) -> None:
    await _broadcast(raw_json)                  # send raw batch to dashboard

    for proc in PROCESSORS:                     # stage 1
        derived_batches = proc.process(batch)
        for derived in derived_batches:
            await _broadcast(derived.model_dump_json())
            for clf in CLASSIFIERS:             # stage 2 (on derived, not raw)
                clf_batches = clf.process(derived)
                for clf_out in clf_batches:
                    await _broadcast(clf_out.model_dump_json())
```

Classifiers receive derived feature batches, not raw IMU batches. This is intentional — it keeps the classifier decoupled from the hardware layer and lets it be tested against pre-computed features.

All `process()` calls are wrapped in `try/except` so one crashing processor or classifier does not stop the pipeline.

---

## Stage 1 processors

All processors live in `backend/processors/`. Each has a single `process(batch: SensorBatch) -> list[SensorBatch]` method.

### SMAProcessor (`sma.py`)

| | |
|--|--|
| **Input** | `imu_acc` |
| **Output** | `feature_sma`, one sample per input sample (once window fills) |
| **Window** | 25 samples (~1 s at 25 Hz) |
| **Formula** | `sqrt(ax²+ay²+az²)` per sample → running mean over window |

Emits at ~25 Hz once the 25-sample window is full.

---

### DomFreqGyroProcessor (`dom_freq.py`)

| | |
|--|--|
| **Input** | `imu_gyro` |
| **Output** | `feature_dom_freq_gyro`, one sample per input batch |
| **Window** | 50 samples (~2 s at 25 Hz) |
| **Formula** | Hann-windowed FFT of gyro magnitude; peak frequency bin |
| **Sample rate** | Hardcoded 25.0 Hz |

Emits once per incoming gyro batch (~1 Hz) once the window fills.

---

### AccelGyroRatioProcessor (`accel_gyro_ratio.py`)

| | |
|--|--|
| **Input** | `imu_acc` (triggers output) + `imu_gyro` (updates internal window) |
| **Output** | `feature_accel_gyro_ratio`, one sample per accel sample |
| **Window** | 25 samples per sensor (~1 s) |
| **Formula** | `mean_gyro_rad_s / max(mean_accel_g, 0.001)` |

Gyro samples are converted from °/s to rad/s before computing magnitude. Output requires both accel and gyro windows to be full.

---

### RepetitionProcessor (`repetition.py`)

| | |
|--|--|
| **Input** | `imu_gyro` |
| **Output** | `feature_repetition`, one sample per input batch |
| **Window** | 50 samples (~2 s at 25 Hz) |
| **Formula** | `max(spectrum) / sum(spectrum)` on Hann-windowed gyro magnitude FFT |

Same FFT computation as DomFreq but outputs spectral concentration instead of peak frequency.

---

## Stage 2 classifier

### FidgetGateClassifier (`classifier/fidget_gate.py`)

**Inputs consumed:** `feature_sma`, `feature_dom_freq_gyro`

**Outputs emitted:**

| sensor_type | Cadence | Description |
|-------------|---------|-------------|
| `classifier_window_verdict` | ~1 per window | 0 or 1 — did this 5s window pass both checks? |
| `classifier_fidget_score` | ~1 per window | 0.0–1.0 — fraction of recent windows that passed |
| `classifier_fidget_state` | heartbeat + on change | 0 or 1 — hysteresis-stabilized final state |

See [science.md](science.md) for a detailed explanation of the three-layer logic.

---

### Config (`classifier/config.py`)

Ten tunables defined in the `TUNABLES` list. Each is a `Tunable` dataclass:

```python
@dataclass(frozen=True)
class Tunable:
    key: str
    label: str
    default: float
    min: float
    max: float
    step: float
    group: str          # "window" | "voting" | "hysteresis"
    help: str
```

`CONFIG = ClassifierConfig()` is a module-level singleton. It loads `config.json` on import, falls back to defaults if the file is missing or corrupt, and writes to `config.json` on every `CONFIG.set(key, value)` call.

The classifier reads `CONFIG.get(key)` on every window close, so slider changes take effect within one window duration without restarting.

---

## Recorder

Recordings are stored in `backend/recordings/` as two files per session:

**`{id}.jsonl`** — one JSON line per SensorBatch (raw + all derived):
```
{"type":"sensor_batch","sensor_type":"imu_acc","timestamps_ms":[...],"samples":[[...]],...}
{"type":"sensor_batch","sensor_type":"feature_sma","timestamps_ms":[...],"samples":[[...]],...}
...
```

**`{id}.meta.json`** — session metadata:
```json
{
  "id": "20240410_142530",
  "started_at": 1712700330456,
  "stopped_at": 1712700387601,
  "duration_ms": 57145,
  "label": "fidgeting",
  "notes": "pen spinning + finger tapping",
  "sample_counts": {
    "imu_acc": 1420,
    "feature_sma": 1350,
    "classifier_fidget_state": 11
  }
}
```

**Note:** Classifier outputs are recorded in JSONL but are recomputed on replay — the classifier state machine starts fresh. This ensures tuning changes apply to replayed sessions as well.

---

## Replay

`ReplaySource` (`replay.py`) reads a JSONL file and replays batches at 1× real-time speed by sleeping the inter-batch time intervals. It uses the same `_run_pipeline` callback as live ingest, so all processors and classifiers run identically.

**Gap handling:** Pauses longer than 5 s (e.g., between recording chunks) are capped at 5 s to avoid the replay appearing to freeze.

**Progress:** Every 12 batches, a `replay_status` message is broadcast to all control clients so the dashboard progress bar updates smoothly (~every 0.5 s).
