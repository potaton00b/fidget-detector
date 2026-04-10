# Extending the system

## Adding a new feature processor

A processor is any Python object with a `process(batch: SensorBatch) -> list[SensorBatch]` method.

### Step 1 — Create the processor file

```python
# backend/processors/my_feature.py
from __future__ import annotations
from collections import deque
from schemas import SensorBatch

WINDOW_SIZE = 25   # samples (~1 s at 25 Hz)

class MyFeatureProcessor:
    def __init__(self) -> None:
        self._buf: deque[float] = deque(maxlen=WINDOW_SIZE)

    def process(self, batch: SensorBatch) -> list[SensorBatch]:
        if batch.sensor_type != "imu_acc":
            return []

        out_ts, out_vals = [], []
        for ts, sample in zip(batch.timestamps_ms, batch.samples):
            mag = sample[0]                 # or compute from sample channels
            self._buf.append(mag)
            if len(self._buf) < WINDOW_SIZE:
                continue

            value = sum(self._buf) / WINDOW_SIZE   # your formula here

            out_ts.append(ts)
            out_vals.append([value])

        if not out_ts:
            return []

        return [SensorBatch(
            timezone_offset_hours=batch.timezone_offset_hours,
            device_id=batch.device_id,
            sensor_type="feature_my_feature",   # must be unique
            timestamps_ms=out_ts,
            samples=out_vals,
        )]
```

### Step 2 — Register it

In `backend/processors/registry.py`:
```python
from processors.my_feature import MyFeatureProcessor

PROCESSORS: list[Processor] = [
    SMAProcessor(),
    DomFreqGyroProcessor(),
    AccelGyroRatioProcessor(),
    RepetitionProcessor(),
    MyFeatureProcessor(),          # add here
]
```

### Step 3 — Add a stream to the dashboard

In `dashboard/src/config/streams.ts`:
```typescript
{
  id: "feature.my_feature",
  label: "my_feat",
  unit: "units",
  color: "#000000",
  source: { sensor_type: "feature_my_feature", channel: 0 },
},
```

### Step 4 — Add a panel

In `dashboard/src/config/layout.ts`:
```typescript
{
  id: "my_feature",
  title: "My Feature — description",
  component: "TimeSeries",
  streamIds: ["feature.my_feature"],
  grid: { col: "1 / span 12", row: "7 / span 1" },   // choose your row
},
```

That's it. No backend server changes, no dashboard component changes, no routing changes.

---

## Adding a new classifier tunable (slider)

Adding a new slider to the Settings tab is a **one-line change** in `backend/classifier/config.py`.

In the `TUNABLES` list, add a `Tunable(...)` entry:

```python
Tunable(
    "my_threshold",   "My Threshold (units)",
    0.5,              # default
    0.0, 2.0,         # min, max
    0.05,             # step
    "window",         # group: "window" | "voting" | "hysteresis"
    "What this threshold controls.",
),
```

Then read it in the classifier:
```python
value = CONFIG.get("my_threshold")
```

The dashboard Settings tab will render the new slider automatically on next page load. The slider persists to `config.json` automatically.

---

## Adding a multi-channel feature stream

If your processor emits 3-channel samples (like raw IMU), add one stream entry per channel:

```typescript
// streams.ts
{ id: "feature.my_xyz.x", label: "mx", unit: "u", color: "#000",
  source: { sensor_type: "feature_my_xyz", channel: 0 } },
{ id: "feature.my_xyz.y", label: "my", unit: "u", color: "#555",
  source: { sensor_type: "feature_my_xyz", channel: 1 } },
{ id: "feature.my_xyz.z", label: "mz", unit: "u", color: "#aaa",
  source: { sensor_type: "feature_my_xyz", channel: 2 } },
```

Then reference all three in one panel:
```typescript
// layout.ts
{
  id: "my_xyz",
  title: "My XYZ Feature",
  component: "TimeSeries",
  streamIds: ["feature.my_xyz.x", "feature.my_xyz.y", "feature.my_xyz.z"],
  grid: { col: "1 / span 12", row: "7 / span 1" },
},
```

---

## Adding a new classifier

A classifier is the same shape as a processor (`process(batch) -> list[SensorBatch]`), but lives in `backend/classifier/`.

```python
# backend/classifier/my_classifier.py
from schemas import SensorBatch
from classifier.config import CONFIG

class MyClassifier:
    def process(self, batch: SensorBatch) -> list[SensorBatch]:
        if batch.sensor_type != "feature_sma":
            return []

        value = float(batch.samples[-1][0] < CONFIG.get("sma_max"))
        return [SensorBatch(
            timezone_offset_hours=batch.timezone_offset_hours,
            device_id=batch.device_id,
            sensor_type="classifier_my_output",
            timestamps_ms=[batch.timestamps_ms[-1]],
            samples=[[value]],
        )]
```

Register in `backend/classifier/registry.py`:
```python
from classifier.my_classifier import MyClassifier
CLASSIFIERS = [FidgetGateClassifier(), MyClassifier()]
```

Add a stream and panel as above.

---

## Moving or resizing a panel

Edit the `grid` field in `dashboard/src/config/layout.ts`:

```typescript
grid: { col: "1 / span 6", row: "3 / span 2" }
// col: start at column 1, span 6 columns (left half)
// row: start at row 3, span 2 rows (double-height)
```

The grid is 12 columns wide. `col: "1 / span 12"` = full width.

---

## Changing the ring buffer size

The dashboard keeps 2000 samples per stream (default). Larger buffers show more history in the scrollable view.

In `dashboard/src/data/dataStore.ts`:
```typescript
const BUFFER_SIZE = 2000;   // increase for more history
```

At 60 Hz that is ~33 seconds. At 1 Hz it is ~33 minutes. Larger buffers use more memory but are not otherwise expensive.

---

## Changing the visible time window in plots

uPlot is configured to show the last 750 samples by default (~30 s at 25 Hz). To change this, look for the `trimToWindow` or series data slicing in `dashboard/src/components/TimeSeriesPanel.tsx`.

---

## Adding a control command to the backend

Add a new branch in `_handle_control` in `backend/server.py`:

```python
if t == "my_command":
    result = do_something(msg.get("arg"))
    return {"type": "my_response", "result": result}
```

No route registration needed — all control messages go through `_handle_control` via the `/ws/control` endpoint.

To call it from the dashboard:
```typescript
import { sendControlAndWait } from "../data/control";

const reply = await sendControlAndWait({ type: "my_command", arg: "value" }, "my_response");
console.log(reply.result);
```
