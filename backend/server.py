"""server.py — fidget-detector backend.

Phase 1: connection verification + IMU logging.
Phase 2: fan-out to dashboard clients + processor pipeline scaffold.
Phase 3: recording, replay, /ws/control command channel.

WebSocket endpoints:
    /ws/ingest/{subject_id}  — receives SensorBatches from the EmotiBit client
    /ws/dashboard            — pushes every batch (raw + derived) to dashboard clients
    /ws/control              — bidirectional command channel for recording/replay

Run:
    uvicorn server:app --port 8080 --reload
"""

import json
import logging

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from pydantic import ValidationError

from classifier.config import CONFIG
from classifier.registry import CLASSIFIERS
from processors.registry import PROCESSORS
from recorder import Recorder, list_recordings
from replay import ReplaySource
from schemas import HandshakeMessage, SensorBatch, SyncPairMessage
from source_manager import SourceManager

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s  %(levelname)-8s  %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("fidget")

app = FastAPI(title="fidget-detector", version="0.3.0")

# IMU sensor types we want to highlight in the logs
_IMU_TYPES = {"imu_acc", "imu_gyro", "imu_mag"}

# ── Singletons ────────────────────────────────────────────────────────────────

recorder = Recorder()
replay_source = ReplaySource()
source_manager = SourceManager()

# ── Dashboard fan-out ─────────────────────────────────────────────────────────

dashboard_clients: set[WebSocket] = set()
control_clients: set[WebSocket] = set()


@app.websocket("/ws/dashboard")
async def dashboard_feed(ws: WebSocket) -> None:
    await ws.accept()
    dashboard_clients.add(ws)
    log.info("Dashboard connected  (%d total)", len(dashboard_clients))
    try:
        while True:
            await ws.receive_text()  # keepalive drain — dashboard doesn't send real messages
    except WebSocketDisconnect:
        dashboard_clients.discard(ws)
        log.info("Dashboard disconnected  (%d remaining)", len(dashboard_clients))


async def _broadcast(text: str) -> None:
    """Send text to all dashboard clients; prune dead connections."""
    dead = []
    for client in dashboard_clients:
        try:
            await client.send_text(text)
        except Exception:
            dead.append(client)
    for d in dead:
        dashboard_clients.discard(d)


async def _broadcast_control(msg: dict) -> None:
    """Send a control message to all /ws/control clients."""
    text = json.dumps(msg)
    dead = []
    for client in control_clients:
        try:
            await client.send_text(text)
        except Exception:
            dead.append(client)
    for d in dead:
        control_clients.discard(d)


# ── Replay callbacks ──────────────────────────────────────────────────────────


async def _replay_batch_cb(batch: SensorBatch) -> None:
    """Called by ReplaySource for each replayed batch — same pipeline as live."""
    await _run_pipeline(batch, batch.model_dump_json())


async def _replay_status_cb(status: dict) -> None:
    """Called by ReplaySource to push replay progress to control clients."""
    await _broadcast_control(status)


replay_source.set_callbacks(_replay_batch_cb, _replay_status_cb)

# ── Control WebSocket ─────────────────────────────────────────────────────────


@app.websocket("/ws/control")
async def control_ws(ws: WebSocket) -> None:
    await ws.accept()
    control_clients.add(ws)
    log.info("Control client connected  (%d total)", len(control_clients))
    try:
        while True:
            raw = await ws.receive_text()
            try:
                msg = json.loads(raw)
            except json.JSONDecodeError:
                continue
            response = await _handle_control(msg)
            if response is not None:
                await ws.send_text(json.dumps(response))
    except WebSocketDisconnect:
        control_clients.discard(ws)
        log.info("Control client disconnected  (%d remaining)", len(control_clients))


async def _handle_control(msg: dict) -> dict | None:
    t = msg.get("type")

    if t == "recorder_start":
        recording_id = recorder.start()
        return {"type": "recorder_started", "recording_id": recording_id}

    if t == "recorder_stop":
        meta = recorder.stop()
        return {"type": "recorder_stopped", **meta}

    if t == "recorder_annotate":
        recorder.annotate(
            msg["recording_id"],
            msg.get("label", ""),
            msg.get("notes", ""),
        )
        return {"type": "ok"}

    if t == "recordings_list":
        return {"type": "recordings_list", "recordings": list_recordings()}

    if t == "replay_load":
        try:
            status = replay_source.load(msg["recording_id"])
        except FileNotFoundError as exc:
            return {"type": "error", "message": str(exc)}
        source_manager.set_mode("replay")
        # Tell dashboard clients to clear ring buffers
        await _broadcast_control({"type": "source_reset"})
        return status  # {"type": "replay_status", ...}

    if t == "replay_play":
        replay_source.play()
        await _broadcast_control(replay_source.status())
        return {"type": "ok"}

    if t == "replay_pause":
        replay_source.pause()
        await _broadcast_control(replay_source.status())
        return {"type": "ok"}

    if t == "replay_restart":
        replay_source.restart()
        await _broadcast_control(replay_source.status())
        return {"type": "ok"}

    if t == "replay_stop":
        replay_source.stop()
        await _broadcast_control(replay_source.status())
        return {"type": "ok"}

    if t == "mode_set":
        mode = msg.get("mode", "live")
        source_manager.set_mode(mode)
        if mode == "live":
            replay_source.stop()
        # Tell dashboard to clear ring buffers on mode switch
        await _broadcast_control({"type": "source_reset"})
        return {"type": "ok"}

    if t == "config_get":
        return {
            "type": "config",
            "schema": CONFIG.schema(),   # tunable metadata for auto-rendering sliders
            "values": CONFIG.as_dict(),  # current values keyed by tunable.key
        }

    if t == "config_set":
        key = msg.get("key")
        value = msg.get("value")
        try:
            CONFIG.set(key, value)
        except KeyError:
            return {"type": "error", "message": f"unknown tunable: {key}"}
        # Fan update to all control clients so multiple tabs stay in sync
        await _broadcast_control({"type": "config_updated", "key": key, "value": CONFIG.get(key)})
        return {"type": "ok"}

    return None


# ── Health ────────────────────────────────────────────────────────────────────


@app.get("/")
async def health():
    return {"status": "ok", "service": "fidget-detector"}


# ── Pipeline helper ───────────────────────────────────────────────────────────


async def _run_pipeline(batch: SensorBatch, raw_json: str) -> None:
    """Broadcast raw batch, run stage-1 processors, then stage-2 classifiers."""
    await _broadcast(raw_json)
    for proc in PROCESSORS:
        try:
            results = proc.process(batch)
            if results:
                log.debug(
                    "  -> %s emitted %d batch(es) from %s",
                    type(proc).__name__, len(results), batch.sensor_type,
                )
            for derived in results:
                await _broadcast(derived.model_dump_json())
                # Fan each derived feature batch into stage-2 classifiers
                for clf in CLASSIFIERS:
                    try:
                        clf_results = clf.process(derived)
                        for clf_out in clf_results:
                            await _broadcast(clf_out.model_dump_json())
                    except Exception:
                        log.exception("Classifier %s failed", type(clf).__name__)
        except Exception:
            log.exception("Processor %s failed", type(proc).__name__)


# ── Ingest ────────────────────────────────────────────────────────────────────


@app.websocket("/ws/ingest/{subject_id}")
async def ingest(ws: WebSocket, subject_id: str) -> None:
    await ws.accept()
    log.info("Client connected  subject=%s", subject_id)

    # ── Handshake ─────────────────────────────────────────────────────────────
    try:
        raw = await ws.receive_text()
        msg = json.loads(raw)
        HandshakeMessage.model_validate(msg)
        tz = msg["timezone_offset_hours"]
        log.info("Handshake OK  subject=%s  tz=%+dh", subject_id, tz)
    except Exception as exc:
        log.warning("Handshake failed: %s — closing", exc)
        await ws.close(code=4000)
        return

    # ── Message loop ──────────────────────────────────────────────────────────
    try:
        while True:
            raw = await ws.receive_text()
            try:
                data = json.loads(raw)
            except json.JSONDecodeError:
                log.debug("Non-JSON message ignored")
                continue

            msg_type = data.get("type")

            if msg_type == "sensor_batch":
                # Drop live data while replaying
                if source_manager.get_mode() != "live":
                    continue
                batch = await _handle_sensor_batch(data, raw)
                if batch is not None:
                    await _run_pipeline(batch, raw)

            elif msg_type == "sync_pair":
                try:
                    sync = SyncPairMessage.model_validate(data)
                    log.debug(
                        "Sync  device=%s  rtt=%dms",
                        sync.device_id,
                        sync.round_trip_ms,
                    )
                except ValidationError as exc:
                    log.warning("Invalid sync_pair: %s", exc)

            else:
                log.debug("Unknown message type: %s", msg_type)

    except WebSocketDisconnect:
        log.info("Client disconnected  subject=%s", subject_id)


async def _handle_sensor_batch(data: dict, raw: str) -> SensorBatch | None:
    """Validate, log, and record a SensorBatch.

    Returns None if the batch is invalid (already logged a warning).
    Note: broadcasting is handled by _run_pipeline(), not here.
    """
    try:
        batch = SensorBatch.model_validate(data)
    except ValidationError as exc:
        log.warning("Invalid sensor_batch: %s", exc)
        return None

    n = len(batch.samples)

    if batch.sensor_type in _IMU_TYPES:
        first = batch.samples[0]
        vals = "  ".join(f"{v:+.4f}" for v in first)
        log.info("[%-9s] %3d samples | first: [%s]", batch.sensor_type, n, vals)
    else:
        log.info("[%-9s] %3d samples", batch.sensor_type, n)

    # Write to active recording if one is running
    recorder.write(batch)

    return batch
