"""base.py — Processor protocol.

A Processor receives one raw SensorBatch and returns zero or more derived
SensorBatches (e.g. a magnitude stream computed from imu_acc).

Rules:
  - Processors MAY hold state (ring buffers, counters, accumulators).
  - Processors MUST NOT do I/O.  All I/O is the server's responsibility.
  - Processors should be pure enough to be lifted into Spine / modality-validator.
"""

from __future__ import annotations

from typing import Protocol, runtime_checkable

from schemas import SensorBatch


@runtime_checkable
class Processor(Protocol):
    def process(self, batch: SensorBatch) -> list[SensorBatch]: ...
