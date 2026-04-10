"""schemas.py — ingest message schemas.

Copied from modality-validator/src/api/schemas/ingest.py and simplified:
  - Removed binary audio/video models (not needed for fidget detection)
  - Removed modality-validator-specific imports; uses plain Pydantic types
  - SensorType is an open string (no enum restriction) for flexibility
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator


# ── Shared field constraints ─────────────────────────────────────────────────

_NonEmptyStr     = Annotated[str, Field(min_length=1)]
_TimestampMs     = Annotated[int, Field(ge=0)]
_TzOffset        = Annotated[int, Field(ge=-12, le=14)]
_NonNegativeInt  = Annotated[int, Field(ge=0)]


# ── JSON message models ──────────────────────────────────────────────────────


class HandshakeMessage(BaseModel):
    """First message sent by client after WebSocket open."""

    model_config = ConfigDict(frozen=True)

    type: Literal["handshake"]
    timezone_offset_hours: _TzOffset


class SensorBatch(BaseModel):
    """Batch of timestamped sensor samples from one device.

    sensor_type values from EmotiBit:
        imu_acc   — accelerometer (3 channels: x, y, z)  g
        imu_gyro  — gyroscope     (3 channels: x, y, z)  deg/s
        imu_mag   — magnetometer  (3 channels: x, y, z)  uT
        ppg       — PPG IR        (1 channel)
        eda       — EDA           (1 channel)
        temp      — temperature   (1 channel)
    """

    model_config = ConfigDict(frozen=True)

    type: Literal["sensor_batch"] = "sensor_batch"
    timezone_offset_hours: _TzOffset
    device_id: _NonEmptyStr
    sensor_type: str
    timestamps_ms: list[_TimestampMs]
    samples: list[list[float]]

    @model_validator(mode="after")
    def _validate_lengths(self) -> SensorBatch:
        if len(self.timestamps_ms) != len(self.samples):
            msg = "timestamps_ms and samples must have same length"
            raise ValueError(msg)
        if len(self.timestamps_ms) == 0:
            msg = "at least one sample required"
            raise ValueError(msg)
        return self


class SyncPairMessage(BaseModel):
    """Clock sync measurement pair from client.

    Used to build an affine model: phone_ts = a * device_ts + b
    which corrects EmotiBit's internal clock to wall time.
    """

    model_config = ConfigDict(frozen=True)

    type: Literal["sync_pair"] = "sync_pair"
    timezone_offset_hours: _TzOffset
    device_id: _NonEmptyStr
    phone_ts: _TimestampMs
    device_ts: _TimestampMs
    round_trip_ms: _NonNegativeInt
