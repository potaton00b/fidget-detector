"""config.py — tunable knobs for the classifier layer.

To add a new slider: append one entry to TUNABLES.
The dashboard auto-renders it; the classifier picks it up on the next
window close (windowing/voting knobs) or immediately (hysteresis knobs).
No other file needs changing.
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path


@dataclass(frozen=True)
class Tunable:
    key: str
    label: str
    default: float
    min: float
    max: float
    step: float
    group: str   # "window" | "voting" | "hysteresis"
    help: str = ""


TUNABLES: list[Tunable] = [
    # ── Layer 1 — per-window checks ───────────────────────────────────────────
    Tunable(
        "window_s", "Window duration (s)",
        5.0, 1.0, 15.0, 0.5, "window",
        "Length of each per-window evaluation in seconds.",
    ),
    Tunable(
        "sma_max", "SMA max (g)",
        2.0, 0.5, 5.0, 0.1, "window",
        "Window fails if mean SMA exceeds this value.",
    ),
    Tunable(
        "f_star_min_hz", "f* minimum (Hz)",
        4.0, 0.5, 10.0, 0.25, "window",
        "f* samples must be >= this to count as fidget-like.",
    ),
    Tunable(
        "f_star_frac", "f* fraction required",
        0.5, 0.0, 1.0, 0.05, "window",
        "Window passes only if this fraction of f* samples exceed the minimum.",
    ),

    # ── Layer 2 — voting ──────────────────────────────────────────────────────
    Tunable(
        "num_vote_windows", "Voting window count",
        5, 1, 20, 1, "voting",
        "How many recent windows to consider.",
    ),
    Tunable(
        "min_votes", "Votes required",
        3, 1, 20, 1, "voting",
        "How many of those windows must pass for the score to exceed 0.5.",
    ),

    # ── Layer 3 — hysteresis ──────────────────────────────────────────────────
    Tunable(
        "enter_score", "Enter score",
        0.6, 0.0, 1.0, 0.05, "hysteresis",
        "fidget_score must reach this to begin entering FIDGETING.",
    ),
    Tunable(
        "enter_hold_s", "Enter hold (s)",
        3.0, 0.0, 30.0, 0.5, "hysteresis",
        "Score must stay >= enter_score for this long before state flips to FIDGETING.",
    ),
    Tunable(
        "exit_score", "Exit score",
        0.2, 0.0, 1.0, 0.05, "hysteresis",
        "fidget_score must drop to this to begin exiting FIDGETING.",
    ),
    Tunable(
        "exit_hold_s", "Exit hold (s)",
        5.0, 0.0, 60.0, 0.5, "hysteresis",
        "Score must stay <= exit_score for this long before state flips to IDLE.",
    ),
]

TUNABLE_BY_KEY: dict[str, Tunable] = {t.key: t for t in TUNABLES}

# Written next to this file; not checked in.
CONFIG_PATH = Path(__file__).parent / "config.json"


class ClassifierConfig:
    """In-memory config with JSON persistence.  Instantiated once at import."""

    def __init__(self) -> None:
        self._values: dict[str, float] = {t.key: t.default for t in TUNABLES}
        self._load()

    def _load(self) -> None:
        if not CONFIG_PATH.exists():
            return
        try:
            data = json.loads(CONFIG_PATH.read_text())
            for k, v in data.items():
                if k in TUNABLE_BY_KEY:
                    self._values[k] = float(v)
        except Exception:
            pass  # corrupt file → fall back to defaults silently

    def save(self) -> None:
        CONFIG_PATH.write_text(json.dumps(self._values, indent=2))

    def get(self, key: str) -> float:
        return self._values[key]

    def set(self, key: str, value: float) -> None:
        if key not in TUNABLE_BY_KEY:
            raise KeyError(key)
        t = TUNABLE_BY_KEY[key]
        self._values[key] = max(t.min, min(t.max, float(value)))
        self.save()

    def as_dict(self) -> dict[str, float]:
        return dict(self._values)

    def schema(self) -> list[dict]:
        """Serializable tunable metadata for the dashboard auto-renderer."""
        return [
            {
                "key": t.key,
                "label": t.label,
                "default": t.default,
                "min": t.min,
                "max": t.max,
                "step": t.step,
                "group": t.group,
                "help": t.help,
            }
            for t in TUNABLES
        ]


# Singleton — imported everywhere that needs to read or write config.
CONFIG = ClassifierConfig()
