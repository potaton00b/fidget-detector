"""registry.py — active processor list.

Add processor instances here to activate them.  The server iterates this list
for every incoming SensorBatch and broadcasts all derived batches to the dashboard.

Emission rates (emotibit-client flushes at 1 Hz, ~60 samples/batch):
  - SMAProcessor              -> feature_sma              ~60 Hz (per accel sample)
  - AccelGyroRatioProcessor   -> feature_accel_gyro_ratio ~60 Hz (per accel sample)
  - DomFreqGyroProcessor      -> feature_dom_freq_gyro    ~1 Hz  (per gyro batch)
  - RepetitionProcessor       -> feature_repetition       ~1 Hz  (per gyro batch)
"""

from __future__ import annotations

from processors.accel_gyro_ratio import AccelGyroRatioProcessor
from processors.base import Processor
from processors.dom_freq import DomFreqGyroProcessor
from processors.repetition import RepetitionProcessor
from processors.sma import SMAProcessor

PROCESSORS: list[Processor] = [
    SMAProcessor(),
    DomFreqGyroProcessor(),
    AccelGyroRatioProcessor(),
    RepetitionProcessor(),
]
