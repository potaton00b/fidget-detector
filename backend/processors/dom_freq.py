"""dom_freq.py — Dominant frequency of gyro processor.

Computes the peak-power frequency in imu_gyro magnitude over a rolling window.
Uses a sample-count window (50 samples ≈ 2 s at 25 Hz) rather than a
time-based window, because EmotiBit bundles multiple samples per packet and
all samples in a GX packet share the same device timestamp — making
timestamp-span checks unreliable for window-fullness detection.

FFT uses a Hann window and mean-centering (no scipy dependency).
Sample rate is assumed to be 25 Hz (confirmed by ~25 samples per 1-second batch).

Walking:   dominant frequency ≈ 1–2 Hz (stride rate)
Fidgeting: dominant frequency ≈ 3–10 Hz (finger/wrist motion)

Emits one value per incoming imu_gyro batch (~1 Hz) once the window is full.
"""

from __future__ import annotations

import math
from collections import deque

import numpy as np

from schemas import SensorBatch

WINDOW_SIZE = 50   # samples (~2 s at 25 Hz nominal)
FS = 25.0          # Hz — nominal EmotiBit IMU sample rate


class DomFreqGyroProcessor:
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
        freqs = np.fft.rfftfreq(WINDOW_SIZE, d=1.0 / FS)
        dom_freq = float(freqs[np.argmax(spectrum)])

        return [
            SensorBatch(
                timezone_offset_hours=batch.timezone_offset_hours,
                device_id=batch.device_id,
                sensor_type="feature_dom_freq_gyro",
                timestamps_ms=[batch.timestamps_ms[-1]],
                samples=[[dom_freq]],
            )
        ]
