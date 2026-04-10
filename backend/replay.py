"""replay.py — episode replay source.

Reads a JSONL recording and feeds batches into the processor pipeline at
1× real-time speed by sleeping between batches based on the device timestamps.
"""

from __future__ import annotations

import asyncio
import json
import logging
from typing import Awaitable, Callable

from schemas import SensorBatch
from recorder import RECORDINGS_DIR

log = logging.getLogger("fidget.replay")

BatchCallback = Callable[[SensorBatch], Awaitable[None]]
StatusCallback = Callable[[dict], Awaitable[None]]


class ReplaySource:
    def __init__(self) -> None:
        self._recording_id: str | None = None
        self._playing = False
        self._paused = False
        self._task: asyncio.Task | None = None
        self._position_ms: int = 0
        self._duration_ms: int = 0
        self._on_batch: BatchCallback | None = None
        self._on_status: StatusCallback | None = None

    def set_callbacks(
        self,
        on_batch: BatchCallback,
        on_status: StatusCallback,
    ) -> None:
        self._on_batch = on_batch
        self._on_status = on_status

    # ── Public API ────────────────────────────────────────────────────────────

    def load(self, recording_id: str) -> dict:
        """Load a recording. Returns the initial replay_status dict."""
        meta_path = RECORDINGS_DIR / f"{recording_id}.meta.json"
        if not meta_path.exists():
            raise FileNotFoundError(f"No recording: {recording_id}")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))

        # Stop any current playback before loading a new one
        self._stop_task()

        self._recording_id = recording_id
        self._duration_ms = meta.get("duration_ms", 0)
        self._position_ms = 0
        self._playing = False
        self._paused = False
        log.info(
            "Loaded recording  id=%s  duration_ms=%d",
            recording_id,
            self._duration_ms,
        )
        return self.status()

    def play(self) -> None:
        """Start or resume playback."""
        if not self._recording_id:
            return
        if self._task and not self._task.done():
            # Already running — just unpause
            self._paused = False
            return
        self._playing = True
        self._paused = False
        self._task = asyncio.create_task(self._play_loop())

    def pause(self) -> None:
        self._paused = True

    def stop(self) -> None:
        self._stop_task()
        self._position_ms = 0

    def restart(self) -> None:
        self._stop_task()
        self._position_ms = 0
        self.play()

    def status(self) -> dict:
        return {
            "type": "replay_status",
            "recording_id": self._recording_id,
            "playing": self._playing and not self._paused,
            "paused": self._paused,
            "position_ms": self._position_ms,
            "duration_ms": self._duration_ms,
        }

    # ── Internal ──────────────────────────────────────────────────────────────

    def _stop_task(self) -> None:
        self._playing = False
        self._paused = False
        if self._task and not self._task.done():
            self._task.cancel()
        self._task = None

    async def _play_loop(self) -> None:
        path = RECORDINGS_DIR / f"{self._recording_id}.jsonl"
        if not path.exists():
            log.error("JSONL file missing for id=%s", self._recording_id)
            self._playing = False
            return

        prev_ts: int | None = None
        start_ts: int | None = None
        batch_count = 0

        try:
            with open(path, encoding="utf-8") as f:
                for line in f:
                    line = line.strip()
                    if not line:
                        continue

                    # Wait while paused
                    while self._paused:
                        await asyncio.sleep(0.05)
                        if not self._playing:
                            return

                    if not self._playing:
                        return

                    try:
                        data = json.loads(line)
                        batch = SensorBatch.model_validate(data)
                    except Exception as exc:  # noqa: BLE001
                        log.warning("Skip bad line in replay: %s", exc)
                        continue

                    cur_ts = batch.timestamps_ms[0]
                    if start_ts is None:
                        start_ts = cur_ts

                    # Track position as time elapsed within the recording
                    self._position_ms = cur_ts - start_ts

                    # Sleep to preserve 1× real-time pacing
                    if prev_ts is not None:
                        sleep_ms = cur_ts - prev_ts
                        # Sanity cap: skip extreme gaps (>5 s) to avoid freezing
                        if 0 < sleep_ms < 5000:
                            await asyncio.sleep(sleep_ms / 1000)
                    prev_ts = cur_ts

                    # Feed batch into the pipeline
                    if self._on_batch:
                        await self._on_batch(batch)

                    # Broadcast status ~every 12 batches (~0.5 s at 25 Hz)
                    batch_count += 1
                    if batch_count % 12 == 0 and self._on_status:
                        await self._on_status(self.status())

        except asyncio.CancelledError:
            pass
        finally:
            self._playing = False
            self._paused = False
            if self._on_status:
                await self._on_status(self.status())
            log.info("Replay finished  id=%s", self._recording_id)
