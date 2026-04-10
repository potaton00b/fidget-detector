"""sma.py — Signal Magnitude Area processor.

Computes mean(sqrt(ax²+ay²+az²)) over a rolling window of imu_acc samples.
Uses a sample-count window (25 samples ≈ 1 s at 25 Hz) rather than a
time-based window, because EmotiBit bundles multiple samples per packet
and all samples in a packet share the same device timestamp — making
timestamp-span checks unreliable for window-fullness detection.

SMA ≈ 1.0 g when still (gravity only).
SMA > 1.3 g while walking.
SMA stays near 1.0 g during seated fidgeting.
"""

from __future__ import annotations

import math
from collections import deque

from schemas import SensorBatch

WINDOW_SIZE = 25  # samples (~1 s at 25 Hz nominal)


class SMAProcessor:
    def __init__(self) -> None:
        self._buf: deque[float] = deque(maxlen=WINDOW_SIZE)
        self._sum: float = 0.0

    def process(self, batch: SensorBatch) -> list[SensorBatch]:
        if batch.sensor_type != "imu_acc":
            return []

        out_ts: list[int] = []
        out_vals: list[list[float]] = []

        for ts, sample in zip(batch.timestamps_ms, batch.samples):
            mag = math.sqrt(sum(v * v for v in sample))
            if len(self._buf) == WINDOW_SIZE:
                self._sum -= self._buf[0]   # evicted by the upcoming append
            self._buf.append(mag)
            self._sum += mag

            if len(self._buf) >= WINDOW_SIZE:
                out_ts.append(ts)
                out_vals.append([self._sum / WINDOW_SIZE])

        if not out_ts:
            return []

        return [
            SensorBatch(
                timezone_offset_hours=batch.timezone_offset_hours,
                device_id=batch.device_id,
                sensor_type="feature_sma",
                timestamps_ms=out_ts,
                samples=out_vals,
            )
        ]
