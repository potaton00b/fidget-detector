"""fidget_gate.py — per-window AND gate + voting + hysteresis.

Stage 2 classifier: consumes feature SensorBatches (feature_sma and
feature_dom_freq_gyro) and emits three classifier streams:

  classifier_window_verdict   binary 0/1, once per window (~every window_s)
  classifier_fidget_score     float 0–1, once per window (after voting deque fills)
  classifier_fidget_state     binary 0/1, heartbeat every window + on state change

Three debouncing layers:
  1. Per-window hard AND:  sma_mean < sma_max  AND  f*_frac >= f_star_frac
  2. Rolling vote:         fidget_score = passing_windows / num_vote_windows
  3. Schmitt-trigger:      asymmetric enter/exit hold durations on fidget_score

All tunable knobs are read from classifier.config.CONFIG on every window
close, so slider changes take effect within one window without restarting.
"""
from __future__ import annotations

from collections import deque

from schemas import SensorBatch
from classifier.config import CONFIG


class FidgetGateClassifier:
    def __init__(self) -> None:
        # (ts_ms, value) buffers for the current open window
        self._sma_buf: list[tuple[int, float]] = []
        self._fstar_buf: list[tuple[int, float]] = []
        self._window_start_ms: int | None = None

        # Layer 2 — rolling vote deque
        cap = int(CONFIG.get("num_vote_windows"))
        self._vote_deque: deque[int] = deque(maxlen=cap)
        self._last_vote_cap: int = cap

        # Layer 3 — Schmitt-trigger state machine
        self._state: int = 0          # 0 = IDLE, 1 = FIDGETING
        self._enter_t0: int | None = None
        self._exit_t0: int | None = None

    # ── Public interface ──────────────────────────────────────────────────────

    def process(self, batch: SensorBatch) -> list[SensorBatch]:
        """Ingest one feature batch.  Returns 0–3 classifier SensorBatches."""
        if batch.sensor_type == "feature_sma":
            self._sma_buf.extend(
                zip(batch.timestamps_ms, (s[0] for s in batch.samples))
            )
        elif batch.sensor_type == "feature_dom_freq_gyro":
            self._fstar_buf.extend(
                zip(batch.timestamps_ms, (s[0] for s in batch.samples))
            )
        else:
            return []

        # Latch window start to the first SMA sample we ever receive
        if self._window_start_ms is None and self._sma_buf:
            self._window_start_ms = self._sma_buf[0][0]
        if self._window_start_ms is None:
            return []

        window_ms = int(CONFIG.get("window_s") * 1000)
        latest_ts = max(
            self._sma_buf[-1][0] if self._sma_buf else 0,
            self._fstar_buf[-1][0] if self._fstar_buf else 0,
        )

        out: list[SensorBatch] = []
        # Process all completed windows (handles multi-window jumps on replay)
        while latest_ts - self._window_start_ms >= window_ms:
            window_end_ms = self._window_start_ms + window_ms
            out.extend(self._close_window(batch, window_end_ms))
            self._window_start_ms = window_end_ms
            # Drop samples that belong to the just-closed window
            self._sma_buf = [
                (t, v) for t, v in self._sma_buf if t >= self._window_start_ms
            ]
            self._fstar_buf = [
                (t, v) for t, v in self._fstar_buf if t >= self._window_start_ms
            ]
        return out

    # ── Internal ──────────────────────────────────────────────────────────────

    def _close_window(
        self, src_batch: SensorBatch, window_end_ms: int
    ) -> list[SensorBatch]:
        """Evaluate one closed window and produce classifier outputs."""
        sma_vals = [v for t, v in self._sma_buf if t < window_end_ms]
        fstar_vals = [v for t, v in self._fstar_buf if t < window_end_ms]

        # Need at least one sample from each stream to score a window
        if not sma_vals or not fstar_vals:
            return []

        # Layer 1 — per-window hard AND
        sma_mean = sum(sma_vals) / len(sma_vals)
        n_hits = sum(1 for v in fstar_vals if v >= CONFIG.get("f_star_min_hz"))
        fstar_frac_obs = n_hits / len(fstar_vals)
        passed = int(
            sma_mean < CONFIG.get("sma_max")
            and fstar_frac_obs >= CONFIG.get("f_star_frac")
        )

        # Layer 2 — rolling vote
        self._resize_vote_deque()
        self._vote_deque.append(passed)

        out: list[SensorBatch] = []
        out.append(
            self._emit(src_batch, "classifier_window_verdict", window_end_ms, float(passed))
        )

        if len(self._vote_deque) == self._vote_deque.maxlen:
            score = sum(self._vote_deque) / self._vote_deque.maxlen
            out.append(
                self._emit(src_batch, "classifier_fidget_score", window_end_ms, score)
            )
            out.extend(self._tick_hysteresis(src_batch, window_end_ms, score))

        return out

    def _resize_vote_deque(self) -> None:
        """Resize the voting deque when num_vote_windows slider changes."""
        cap = int(CONFIG.get("num_vote_windows"))
        if cap != self._last_vote_cap:
            # Preserve most-recent entries (up to new capacity)
            self._vote_deque = deque(self._vote_deque, maxlen=cap)
            self._last_vote_cap = cap

    def _tick_hysteresis(
        self, src_batch: SensorBatch, now_ms: int, score: float
    ) -> list[SensorBatch]:
        """Layer 3 — Schmitt trigger.  Returns 0 or 1 fidget_state batch."""
        enter_score = CONFIG.get("enter_score")
        enter_hold_ms = int(CONFIG.get("enter_hold_s") * 1000)
        exit_score = CONFIG.get("exit_score")
        exit_hold_ms = int(CONFIG.get("exit_hold_s") * 1000)

        if self._state == 0:  # IDLE → check entry condition
            if score >= enter_score:
                self._enter_t0 = self._enter_t0 or now_ms
                if now_ms - self._enter_t0 >= enter_hold_ms:
                    self._state = 1
                    self._exit_t0 = None
            else:
                self._enter_t0 = None
        else:  # FIDGETING → check exit condition
            if score <= exit_score:
                self._exit_t0 = self._exit_t0 or now_ms
                if now_ms - self._exit_t0 >= exit_hold_ms:
                    self._state = 0
                    self._enter_t0 = None
            else:
                self._exit_t0 = None

        # Always emit heartbeat so the dashboard panel line stays drawn
        return [
            self._emit(src_batch, "classifier_fidget_state", now_ms, float(self._state))
        ]

    @staticmethod
    def _emit(
        src: SensorBatch, sensor_type: str, ts_ms: int, value: float
    ) -> SensorBatch:
        return SensorBatch(
            timezone_offset_hours=src.timezone_offset_hours,
            device_id=src.device_id,
            sensor_type=sensor_type,
            timestamps_ms=[ts_ms],
            samples=[[value]],
        )
