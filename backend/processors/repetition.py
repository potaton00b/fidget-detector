"""repetition.py — Repetition strength from gyro spectrum.

Measures how periodic (rhythmic) the motion is, independent of amplitude or
frequency.  Uses the same Hann-windowed FFT approach as DomFreqGyroProcessor,
but outputs spectral peak concentration rather than peak frequency.

Output:  peak_concentration = spectrum[peak_bin] / sum(spectrum)   in [0, 1]

  ~1.0 — pure periodic (single dominant frequency, highly rhythmic)
  0.3–0.7 — typical fidgeting or walking (mostly periodic with harmonics/jitter)
  <0.15 — noise, random gestures, or stillness

Uses a sample-count window (50 samples ≈ 2 s at 25 Hz) for the same reason as
DomFreqGyroProcessor — EmotiBit gyro packets bundle many samples under one
timestamp, making time-based window checks unreliable.

Emits one value per incoming imu_gyro batch (~1 Hz) once the window is full.
The threshold for "rhythmic enough" is deferred to Phase 5 tuning.
"""

from __future__ import annotations

import math
from collections import deque

import numpy as np

from schemas import SensorBatch

WINDOW_SIZE = 50    # samples (~2 s at 25 Hz nominal)
MIN_TOTAL = 1e-9    # avoid div-by-zero on near-zero signals


class RepetitionProcessor:
    def __init__(self) -> None:
        self._buf: deque[float] = deque(maxlen=WINDOW_SIZE)

    def process(self, batch: SensorBatch) -> list[SensorBatch]:
        if batch.sensor_type != "imu_gyro":
            return []

        for sample in batch.samples:
            mag = math.sqrt(sum(v * v for v in sample))
            self._buf.append(mag)

        if len(self._buf) < WINDOW_SIZE:
            return []

        values = np.array(self._buf, dtype=np.float64)
        values -= values.mean()
        windowed = values * np.hanning(WINDOW_SIZE)
        spectrum = np.abs(np.fft.rfft(windowed))

        total = float(spectrum.sum())
        concentration = float(spectrum.max() / total) if total > MIN_TOTAL else 0.0

        return [
            SensorBatch(
                timezone_offset_hours=batch.timezone_offset_hours,
                device_id=batch.device_id,
                sensor_type="feature_repetition",
                timestamps_ms=[batch.timestamps_ms[-1]],
                samples=[[concentration]],
            )
        ]
