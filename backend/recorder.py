"""recorder.py — episode recorder.

Writes incoming SensorBatches to a JSONL file, one line per batch.
On stop(), writes a .meta.json sidecar with timing and sample counts.
annotate() updates the sidecar with label and notes after the user fills in the modal.
"""

from __future__ import annotations

import json
import logging
from datetime import datetime, timezone
from pathlib import Path

from schemas import SensorBatch

log = logging.getLogger("fidget.recorder")

RECORDINGS_DIR = Path(__file__).parent / "recordings"


class Recorder:
    def __init__(self) -> None:
        self._active = False
        self._recording_id: str | None = None
        self._file = None
        self._started_at: int | None = None  # ms since epoch
        self._sample_counts: dict[str, int] = {}

    # ── Public API ────────────────────────────────────────────────────────────

    def start(self) -> str:
        """Begin a new recording. Returns the recording_id."""
        if self._active:
            self.stop()

        RECORDINGS_DIR.mkdir(exist_ok=True)
        ts = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")
        self._recording_id = ts
        self._started_at = int(datetime.now(timezone.utc).timestamp() * 1000)
        self._sample_counts = {}

        path = RECORDINGS_DIR / f"{ts}.jsonl"
        self._file = open(path, "w", encoding="utf-8")  # noqa: SIM115
        self._active = True
        log.info("Recording started  id=%s", ts)
        return ts

    def stop(self) -> dict:
        """Stop recording. Returns metadata dict (without label/notes yet)."""
        if not self._active:
            return {}

        self._active = False
        if self._file:
            self._file.flush()
            self._file.close()
            self._file = None

        stopped_at = int(datetime.now(timezone.utc).timestamp() * 1000)
        duration_ms = stopped_at - (self._started_at or stopped_at)

        meta: dict = {
            "id": self._recording_id,
            "started_at": self._started_at,
            "stopped_at": stopped_at,
            "duration_ms": duration_ms,
            "label": None,
            "notes": "",
            "sample_counts": dict(self._sample_counts),
        }

        meta_path = RECORDINGS_DIR / f"{self._recording_id}.meta.json"
        meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
        log.info(
            "Recording stopped  id=%s  duration_ms=%d",
            self._recording_id,
            duration_ms,
        )
        return meta

    def annotate(self, recording_id: str, label: str, notes: str) -> None:
        """Update the .meta.json sidecar with label and notes."""
        meta_path = RECORDINGS_DIR / f"{recording_id}.meta.json"
        if not meta_path.exists():
            log.warning("annotate: no meta for id=%s", recording_id)
            return
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        meta["label"] = label
        meta["notes"] = notes
        meta_path.write_text(json.dumps(meta, indent=2), encoding="utf-8")
        log.info("Annotated  id=%s  label=%s", recording_id, label)

    def is_active(self) -> bool:
        return self._active

    def write(self, batch: SensorBatch) -> None:
        """Write a batch to the current recording."""
        if not self._active or self._file is None:
            return
        self._file.write(batch.model_dump_json() + "\n")
        st = batch.sensor_type
        self._sample_counts[st] = self._sample_counts.get(st, 0) + len(batch.samples)


def list_recordings() -> list[dict]:
    """Return all recordings sorted by started_at descending."""
    if not RECORDINGS_DIR.exists():
        return []
    result = []
    for meta_path in RECORDINGS_DIR.glob("*.meta.json"):
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            result.append(meta)
        except Exception:  # noqa: BLE001
            pass
    result.sort(key=lambda m: m.get("started_at", 0), reverse=True)
    return result
