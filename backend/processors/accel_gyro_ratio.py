"""accel_gyro_ratio.py — Rotation dominance processor.

Computes mean(|gyro_rad/s|) / mean(|accel_g|) over a rolling window.
Gyro is converted from °/s to rad/s before magnitude calculation, which puts
both signals on a comparable human-motion scale (1 g ≈ 1 rad/s for typical
wrist motion), making the ratio dimensionally meaningful.

Interpretation:
  ~0.0 — still or translation-dominant (punch, arm swing with little rotation)
  ~0.5–1.5 — mixed or fidgeting (wrist rotation, finger motion)
  ~1.5–3.0 — rotation-dominant (walking arm swing, vigorous wrist twirl)

Uses sample-count windows (25 samples ≈ 1 s at 25 Hz) because EmotiBit gyro
packets bundle many samples under one timestamp, making time-based window
checks unreliable.

Emits one value per imu_acc sample (~25 Hz) once both windows are full.
Gyro batches only update the gyro window; no output on gyro batches.
"""

from __future__ import annotations

import math
from collections import deque

from schemas import SensorBatch

WINDOW_SIZE = 25                # samples (~1 s at 25 Hz nominal)
ACCEL_EPSILON = 1e-3            # avoid division by zero (accel ≈ 1 g always)
DEG_TO_RAD = math.pi / 180.0   # convert °/s -> rad/s


class AccelGyroRatioProcessor:
    def __init__(self) -> None:
        self._accel_buf: deque[float] = deque(maxlen=WINDOW_SIZE)
        self._accel_sum: float = 0.0

        self._gyro_buf: deque[float] = deque(maxlen=WINDOW_SIZE)
        self._gyro_sum: float = 0.0

    def process(self, batch: SensorBatch) -> list[SensorBatch]:
        if batch.sensor_type == "imu_gyro":
            self._update_gyro(batch)
            return []

        if batch.sensor_type != "imu_acc":
            return []

        return self._process_accel(batch)

    # ── Internal ──────────────────────────────────────────────────────────────

    def _update_gyro(self, batch: SensorBatch) -> None:
        for sample in batch.samples:
            # Convert °/s -> rad/s before magnitude so units match accel (g)
            mag = math.sqrt(sum((v * DEG_TO_RAD) ** 2 for v in sample))
            if len(self._gyro_buf) == WINDOW_SIZE:
                self._gyro_sum -= self._gyro_buf[0]
            self._gyro_buf.append(mag)
            self._gyro_sum += mag

    def _process_accel(self, batch: SensorBatch) -> list[SensorBatch]:
        out_ts: list[int] = []
        out_vals: list[list[float]] = []

        for ts, sample in zip(batch.timestamps_ms, batch.samples):
            mag = math.sqrt(sum(v * v for v in sample))
            if len(self._accel_buf) == WINDOW_SIZE:
                self._accel_sum -= self._accel_buf[0]
            self._accel_buf.append(mag)
            self._accel_sum += mag

            if len(self._accel_buf) < WINDOW_SIZE or len(self._gyro_buf) < WINDOW_SIZE:
                continue

            mean_accel = self._accel_sum / WINDOW_SIZE
            mean_gyro = self._gyro_sum / WINDOW_SIZE   # rad/s
            dominance = mean_gyro / max(mean_accel, ACCEL_EPSILON)

            out_ts.append(ts)
            out_vals.append([dominance])

        if not out_ts:
            return []

        return [
            SensorBatch(
                timezone_offset_hours=batch.timezone_offset_hours,
                device_id=batch.device_id,
                sensor_type="feature_accel_gyro_ratio",
                timestamps_ms=out_ts,
                samples=out_vals,
            )
        ]
