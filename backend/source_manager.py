"""source_manager.py — tracks which data source is currently active.

"live"   — batches come from the EmotiBit client (/ws/ingest)
"replay" — batches come from ReplaySource; live ingest is dropped
"""

from __future__ import annotations

import logging

log = logging.getLogger("fidget.source")

Mode = str  # "live" | "replay"


class SourceManager:
    def __init__(self) -> None:
        self._mode: Mode = "live"

    def get_mode(self) -> Mode:
        return self._mode

    def set_mode(self, mode: Mode) -> None:
        if mode not in ("live", "replay"):
            raise ValueError(f"Invalid mode: {mode!r}")
        if self._mode != mode:
            log.info("Source mode → %s", mode)
        self._mode = mode
