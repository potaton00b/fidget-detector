# fidget-detector

Exploratory repo for detecting fidgeting from EmotiBit IMU data.

## Architecture

```
EmotiBit hardware
    ↓ UDP 3131 (discovery), UDP 3132 (data), TCP 3133 (control)
emotibit-client/   Node.js — discovers EmotiBit, forwards SensorBatch over WebSocket
    ↓ WebSocket ws://localhost:8080
backend/           Python FastAPI — receives data, logs IMU to console
```

## Prerequisites

- [Node.js](https://nodejs.org/) (v18+)
- [uv](https://docs.astral.sh/uv/getting-started/installation/) for Python

## Setup (first time only)

```bash
# From repo root — installs concurrently AND emotibit-client deps (via postinstall)
npm install
```

That's it. No separate Python step needed — `uv run` creates and manages the
backend's `.venv` automatically on first launch.

## Running

```bash
# From repo root — starts backend + EmotiBit client together
npm start
```

Backend output is prefixed in blue, client output in green. Ctrl+C stops both.

## What to expect

Once the EmotiBit is powered on and connected to the same WiFi network:

```
[Client] Scanning 254 IPs on 192.168.x.x/24
[EmotiBit] Discovered at 192.168.x.y
[EmotiBit] Connected — control channel established
[EmotiBit] Streaming sensor data
[imu_acc  ]  60 samples | first: [+0.0123  -0.9831  +0.0412]
[imu_gyro ]  59 samples | first: [+0.0030  -0.0010  +0.0020]
```

## Configuration

| File | What to change |
|---|---|
| `emotibit-client/config.js` | Backend URL, device ID, subnet override |
| Override env var `SUBNET=192.168.1` | Skip subnet auto-detection |
| Override env var `BACKEND_URL=ws://...` | Point client at a different backend |

## Notes

- EmotiBit IMU outputs at ~60 Hz (fixed in firmware, not software-configurable)
- 60 Hz is sufficient for fidget detection — fidget content peaks at ~10 Hz
- Schemas in `backend/schemas.py` match modality-validator for future integration
