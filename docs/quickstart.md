# Quickstart

## Prerequisites

- **Node.js** ≥ 18
- **Python** ≥ 3.11 with [uv](https://github.com/astral-sh/uv) installed (`pip install uv`)
- An **EmotiBit** wearable on the same Wi-Fi network

---

## First-time setup

```bash
cd fidget-detector
npm install
```

This single command installs everything:
- Root npm dependencies (just `concurrently`)
- `emotibit-client/` npm dependencies
- `dashboard/` npm dependencies
- Python backend dependencies via `uv sync`

You only need to run this once, or again after pulling changes.

---

## Running the system

```bash
npm start
```

This starts **three processes simultaneously** using `concurrently`:

| Process | What it does | Port |
|---------|--------------|------|
| `backend` | FastAPI server (processors + classifier + WebSocket) | **8080** |
| `client` | Node.js EmotiBit bridge (UDP ↔ WebSocket) | — |
| `dash` | Vite dev server (React dashboard) | **5173** |

The terminal prefixes and colors each process's output so you can tell them apart.

**Open the dashboard:** [http://localhost:5173](http://localhost:5173)

---

## Expected startup sequence

**1. Backend starts immediately:**
```
[backend] INFO     Application startup complete.
[backend] INFO     Uvicorn running on http://0.0.0.0:8080
```

**2. EmotiBit client starts and scans your local network:**
```
[client] fidget-detector EmotiBit client started
[client] Backend URL: ws://localhost:8080/ws/ingest/fidget-dev
[client] Scanning 254 IPs on 192.168.1.0/24...
```

**3. Once the EmotiBit is found:**
```
[client] Discovered at 192.168.1.42
[client] Connected — control channel established
[client] Streaming sensor data
```

**4. Data starts flowing:**
```
[backend] 14:25:30  INFO      [imu_acc ] 60 samples | first: [+0.0123  -0.9831  +0.0412]
[backend] 14:25:30  INFO      [imu_gyro] 59 samples | first: [+0.0030  -0.0010  +0.0020]
```

**5. Dashboard plots appear** within 1–2 seconds of data arriving.

---

## What you'll see in the dashboard

The **Live** tab shows 15 panels stacked vertically:

| Row | Panel | Updates |
|-----|-------|---------|
| 1 | Accelerometer (3 axes) | ~60 Hz |
| 2 | Gyroscope (3 axes) | ~60 Hz |
| 3 | SMA — Signal Magnitude Area | ~60 Hz |
| 4 | f* — Dominant frequency | ~1 Hz |
| 5 | a/g — Rotation dominance | ~60 Hz |
| 6 | rep — Repetition strength | ~1 Hz |
| 7 | **Fidget state (0/1)** | ~every 5 s |
| 8 | **Fidget score (0–1)** | ~every 5 s |
| 9 | **Per-window verdict (debug)** | ~every 5 s |
| 10–15 | Per-channel raw IMU | ~60 Hz |

The classifier panels (rows 7–9) take about 25 seconds to start populating — they need 5 complete 5-second windows before the vote buffer fills.

---

## Environment variables

You don't normally need these, but they're available if you need to override defaults:

```bash
# Use a specific subnet instead of auto-detecting
SUBNET=192.168.1 npm start

# Point the client at a remote backend
BACKEND_URL=ws://192.168.1.100:8080 npm start

# Override the subject ID (appears in server logs)
SUBJECT_ID=angela npm start

# Override the device ID (appears in recorded data)
DEVICE_ID=emotibit-left-wrist npm start
```

---

## Troubleshooting

**EmotiBit not found (scan completes with no device)**
- Make sure the EmotiBit is powered on and the LED is cycling (not solid)
- Make sure your laptop and the EmotiBit are on the **same Wi-Fi network**
- Some VPNs or firewall rules block UDP broadcast. Try `SUBNET=192.168.x npm start` with your actual subnet

**Dashboard shows "Disconnected"**
- The backend is not running. Check the `[backend]` prefix in the terminal for errors.
- Make sure nothing else is on port 8080: `lsof -i :8080` (macOS/Linux) or `netstat -ano | findstr :8080` (Windows)

**f* and rep panels are empty for the first minute**
- This is normal. These features use a 50-sample rolling window (~2 s at 25 Hz) that needs to fill before emitting. Once it does, they update at ~1 Hz.

**Classifier panels never appear**
- They need 5 complete windows × 5 s each = 25 s to fill the vote buffer. Move the device during this warmup period.

**Settings tab sliders are stuck on defaults after a restart**
- The `backend/classifier/config.json` file may be missing or corrupt. Delete it and restart — defaults will be restored automatically.

---

## Stopping

Press `Ctrl+C` in the terminal. All three processes stop together.
