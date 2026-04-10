# Recording and replay

## Overview

The recording system captures every SensorBatch that flows through the backend pipeline — raw IMU, all four derived features, and classifier outputs — to a JSONL file on disk. Recordings can be replayed at 1× real-time speed through the full pipeline, with all processors and classifiers running identically to live mode.

---

## Starting a recording

1. Open the **Live** tab in the dashboard
2. Make sure the EmotiBit is connected and data is flowing (stream rates should show non-zero Hz)
3. Click the **Record** button in the top bar — it turns active (inverted)
4. Perform your session (fidgeting, walking, stillness, etc.)
5. Click **Stop**
6. A label modal appears — select `fidgeting` or `non_fidgeting`, add optional notes, confirm

The recording is now saved to `backend/recordings/`.

---

## File format

Each recording consists of two files:

### `{id}.jsonl`

One JSON object per line, each a serialized `SensorBatch`. Example lines:

```json
{"type":"sensor_batch","timezone_offset_hours":-5,"device_id":"emotibit","sensor_type":"imu_acc","timestamps_ms":[1000,1017,1033],"samples":[[0.012,-0.983,0.041],[0.010,-0.982,0.039],[0.011,-0.984,0.038]]}
{"type":"sensor_batch","timezone_offset_hours":-5,"device_id":"emotibit","sensor_type":"imu_gyro","timestamps_ms":[1000,1017,1033],"samples":[[0.003,-0.001,0.002],[0.004,-0.001,0.002],[0.003,-0.001,0.001]]}
{"type":"sensor_batch","timezone_offset_hours":-5,"device_id":"emotibit","sensor_type":"feature_sma","timestamps_ms":[1000,1017,1033],"samples":[[1.01],[1.02],[1.01]]}
```

All raw and derived batches are written in the order they were emitted by the pipeline. Classifier output is also written.

### `{id}.meta.json`

Metadata sidecar:

```json
{
  "id": "20240410_142530",
  "started_at": 1712700330456,
  "stopped_at": 1712700387601,
  "duration_ms": 57145,
  "label": "fidgeting",
  "notes": "pen spinning + finger tapping at desk",
  "sample_counts": {
    "imu_acc": 3400,
    "imu_gyro": 3350,
    "feature_sma": 3300,
    "feature_dom_freq_gyro": 57,
    "feature_accel_gyro_ratio": 3300,
    "feature_repetition": 57,
    "classifier_window_verdict": 11,
    "classifier_fidget_score": 7,
    "classifier_fidget_state": 9
  }
}
```

The `label` and `notes` fields come from the modal that appears when you stop a recording. They can be updated later via the `recorder_annotate` control command (used internally by the dashboard modal).

---

## Replaying a recording

1. Open the **Replay** tab in the dashboard
2. The episode table lists all available recordings, newest first
3. Click any row to load that recording
4. Press **Play (▶)**
5. Watch the panels animate with the same data as the original session

**Transport controls:**
- **▶ Play** — start or resume playback
- **⏸ Pause** — pause at current position
- **⏮ Restart** — jump to the beginning and stop
- **■ Stop** — stop and return to position 0

The progress bar and time display update ~every 0.5 seconds during playback.

---

## How replay works

The backend's `ReplaySource` reads the `.jsonl` file and replays each line at its original rate:

1. All batches are read into memory at load time, sorted by the first timestamp in each batch
2. On `play()`, an async task starts iterating through batches
3. For each batch, the task sleeps for the time difference between consecutive batch timestamps
4. Gaps larger than 5 seconds are capped at 5 seconds (prevents apparent freezing between recording chunks)
5. Each batch is passed to the same `_run_pipeline` callback as live ingest

**Important:** The raw IMU batches from the file are fed through the pipeline, which re-runs all processors and classifiers from scratch. The classifier outputs recorded in the `.jsonl` file are **not** replayed — they are discarded and recomputed. This means:

- Tuning the classifier and replaying an old recording will show the new classifier behavior on old data
- If you change a processor, replaying old recordings shows the updated feature values

---

## Classifier state on replay

The classifier state machine starts fresh at the beginning of every replay (IDLE, empty vote buffer). It takes `num_vote_windows × window_s` seconds (default: 5 × 5 = 25 s) before the first `fidget_score` value appears. This warmup is the same as live mode.

---

## Using recordings for tuning

A useful workflow:
1. Record a ~60-second session where you fidget for the first 30 s and sit still for the second 30 s
2. Record a separate session of walking
3. Open the Settings tab and adjust thresholds
4. Replay each recording and observe the fidget_state, fidget_score, and window_verdict panels
5. Find settings where the fidgeting session stays in state=1 throughout and the walking session stays in state=0

---

## Storage location

All recordings live in `backend/recordings/`. This directory is gitignored by default (recordings are large and user-specific). Back up this directory separately if you want to preserve sessions.
