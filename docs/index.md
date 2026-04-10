# fidget-detector — documentation index

fidget-detector is a real-time fidgeting detection system built on EmotiBit IMU wearables. It captures wrist motion at 60 Hz, extracts four signal features, and classifies each 5-second window as fidgeting or not using a three-layer detector with hysteresis — all live in the browser.

---

## Documents in this folder

| File | What it covers |
|------|----------------|
| [quickstart.md](quickstart.md) | Install, run, first session |
| [architecture.md](architecture.md) | System overview, data flow, ports, components |
| [science.md](science.md) | The signal processing & classification science |
| [backend.md](backend.md) | Backend API, WebSocket endpoints, processors, classifier, recording |
| [dashboard.md](dashboard.md) | Dashboard panels, streams, layout config, Settings tab |
| [recording-replay.md](recording-replay.md) | How recording and replay work |
| [tuning.md](tuning.md) | Classifier tuning guide — all 10 knobs explained |
| [extending.md](extending.md) | Adding new processors, streams, panels, tunables |

---

## 30-second summary

```
EmotiBit wrist band
  └─ UDP → emotibit-client (Node.js)
               └─ WebSocket → backend (Python/FastAPI, port 8080)
                                  ├─ Stage 1: extract SMA, f*, a/g, rep
                                  ├─ Stage 2: classify → fidget_state
                                  └─ WebSocket broadcast → dashboard (React, port 5173)
```

**One command to run everything:**

```bash
npm start
```

That's it. Open [http://localhost:5173](http://localhost:5173) to see live data.
