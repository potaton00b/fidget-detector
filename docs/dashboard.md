# Dashboard reference

## Overview

The dashboard is a React 18 + TypeScript application built with Vite. It runs on **port 5173** (dev server) and is started automatically by `npm start`.

Open it at [http://localhost:5173](http://localhost:5173).

The dashboard is a **dumb terminal**: it renders whatever the backend sends. Adding a new feature processor to the backend only requires adding two lines of configuration here — no component code changes.

---

## Tabs

### Live tab
Shows the live panel grid plus a connection header.

- Clicking **Live** sends `mode_set: live` to the backend and clears all ring buffers.

### Replay tab
Shows the replay transport controls and episode list, plus the same panel grid fed by replayed data.

- Clicking **Replay** sends `mode_set: replay` to the backend and clears ring buffers.

### Settings tab
Shows the classifier tuning sliders. Front-end-only — clicking this tab does **not** change the backend mode. The backend continues operating in whichever mode it was in.

---

## Panel layout

Panels are declared in `dashboard/src/config/layout.ts` and placed on a 12-column CSS grid. Current layout:

| Row | Panel title | Streams plotted |
|-----|-------------|-----------------|
| 1 | Accelerometer (g) | imu_acc x, y, z |
| 2 | Gyroscope (°/s) | imu_gyro x, y, z |
| 3 | SMA — Signal Magnitude Area | feature.sma |
| 4 | f* — Dominant frequency of gyro | feature.dom_freq_gyro |
| 5 | a/g — Rotation dominance | feature.accel_gyro_ratio |
| 6 | rep — Repetition strength | feature.repetition |
| 7 | Fidget state (0 = idle / 1 = fidgeting) | classifier.fidget_state |
| 8 | Fidget score (0–1, rolling vote fraction) | classifier.fidget_score |
| 9 | Per-window verdict — debug | classifier.window_verdict |
| 10 | ax — Accel X | imu_acc.x |
| 11 | ay — Accel Y | imu_acc.y |
| 12 | az — Accel Z | imu_acc.z |
| 13 | gx — Gyro X | imu_gyro.x |
| 14 | gy — Gyro Y | imu_gyro.y |
| 15 | gz — Gyro Z | imu_gyro.z |

---

## Streams

Streams are declared in `dashboard/src/config/streams.ts`. Each stream maps a `(sensor_type, channel_index)` pair to a dashboard stream id.

```typescript
{
  id: "feature.sma",          // used in layout.ts streamIds
  label: "SMA",               // shown in panel legend
  unit: "g",                  // shown in legend
  color: "#000000",
  source: {
    sensor_type: "feature_sma",   // must match backend sensor_type exactly
    channel: 0                     // index into the samples array
  }
}
```

All 13 current streams:

| id | sensor_type | channel | label | unit |
|----|-------------|---------|-------|------|
| `imu_acc.x` | imu_acc | 0 | ax | g |
| `imu_acc.y` | imu_acc | 1 | ay | g |
| `imu_acc.z` | imu_acc | 2 | az | g |
| `imu_gyro.x` | imu_gyro | 0 | gx | °/s |
| `imu_gyro.y` | imu_gyro | 1 | gy | °/s |
| `imu_gyro.z` | imu_gyro | 2 | gz | °/s |
| `feature.sma` | feature_sma | 0 | SMA | g |
| `feature.dom_freq_gyro` | feature_dom_freq_gyro | 0 | f* | Hz |
| `feature.accel_gyro_ratio` | feature_accel_gyro_ratio | 0 | a/g | |
| `feature.repetition` | feature_repetition | 0 | rep | |
| `classifier.window_verdict` | classifier_window_verdict | 0 | verdict | |
| `classifier.fidget_score` | classifier_fidget_score | 0 | score | |
| `classifier.fidget_state` | classifier_fidget_state | 0 | state | |

---

## Settings tab

The Settings tab auto-renders sliders from the backend's classifier config schema. No hardcoded slider definitions exist in the dashboard — the schema is fetched from the backend on mount via `config_get`.

On first load: the component sends `config_get` to the backend via `/ws/control` and renders one `<input type="range">` per tunable, grouped into three sections (Window, Voting, Hysteresis).

On slider change: debounced 200 ms, then sends `config_set` to the backend. The backend saves to `classifier/config.json` and broadcasts `config_updated` to all connected control clients, so multiple open tabs stay in sync.

See [tuning.md](tuning.md) for a guide to each slider.

---

## Connection header (Live tab)

The top bar shows:

- **WS state** — `● Connected` / `○ Connecting` / `✕ Disconnected`
- **Stream rates** — current Hz for each stream (updated ~1 Hz)
- **Record button** — starts/stops a recording session
- **Pause button** — pauses ring buffer writes without disconnecting (useful to freeze plots for inspection)

---

## Recording (Live tab)

1. Click **Record** — backend starts a new JSONL file, button turns active
2. Click **Stop** — recording ends, a label modal appears
3. Label the session: `fidgeting` or `non_fidgeting`, add optional notes
4. Recording is saved to `backend/recordings/`

---

## Replay tab

The Replay tab shows:
- **Episode table** — all recordings, sorted newest first, showing label, duration, and notes
- **Transport controls** — Play, Pause, Restart, Stop
- **Progress bar** — visual position in the recording
- **Time display** — `12.3s / 57.1s`

Click any row in the episode table to load that recording. Then press Play.

Replay runs through the full backend pipeline — all processors and classifiers run on the replayed data identically to live mode. Classifier state resets at the start of each replay.

---

## Data flow inside the dashboard

```
/ws/dashboard (raw + derived SensorBatches)
    └─ connection.ts: parse JSON → call onBatch(batch)
         └─ dataStore.ts: look up stream by sensor_type+channel
              └─ write to ring buffer (Float64Array, 2000 samples)
                   └─ increment version counter
                        └─ React components re-render via useSyncExternalStore
                             └─ TimeSeriesPanel: read ring buffer → uPlot redraw
```

The ring buffer holds 2000 samples per stream. At 60 Hz that is ~33 seconds of history; at 1 Hz it is ~33 minutes. uPlot is configured to show the most recent ~30 seconds (750 samples at 25 Hz).

**Why Float64Array?** Avoids JavaScript GC pressure during the continuous redraws. uPlot reads typed arrays directly.

**Why uPlot?** Canvas-based, not SVG. Renders thousands of points per frame without DOM overhead. Redraws happen on every data store version bump, which is every new batch from the backend.

---

## Configuration files (dashboard)

Two files control what panels and streams exist. No component code changes are needed to add a new backend feature.

### `src/config/streams.ts`

Declare a stream → it becomes plottable. Used in layout.ts `streamIds` arrays.

### `src/config/layout.ts`

Declare a panel → it appears in the grid. Panel titles, stream assignments, and grid positions are all here.

Grid placement uses standard CSS `grid-column` / `grid-row` values. The grid is 12 columns wide.

```typescript
grid: { col: "1 / span 12", row: "3 / span 1" }
// Occupies all 12 columns, row 3
```

See [extending.md](extending.md) for step-by-step instructions.
