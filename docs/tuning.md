# Classifier tuning guide

The **Settings** tab in the dashboard exposes 10 sliders that control every aspect of the classifier. Changes take effect within one window duration (~5 s) and persist across server restarts via `backend/classifier/config.json`.

---

## How to use the Settings tab

1. Open the **Settings** tab
2. Sliders load with the last saved values (or defaults if config.json is missing)
3. Drag a slider — the new value is sent to the backend automatically (200 ms debounce)
4. Switch back to **Live** — the classifier will use the new settings within the next window close

You can watch the classifier respond in real time:
- **Per-window verdict** (row 9) shows each 5-second window's raw pass/fail
- **Fidget score** (row 8) shows the rolling vote fraction
- **Fidget state** (row 7) shows the hysteresis-stabilized final output

---

## The 10 tunables

### Group 1: Window — per-window checks

These control how each 5-second window is evaluated.

---

#### `window_s` — Window duration (s)
**Default:** 5.0 s | Range: 1–15 s

How long each evaluation window is. Shorter windows react faster; longer windows are more stable.

- Set **shorter** (2–3 s) if you need faster detection — the cost is more jitter
- Set **longer** (8–10 s) if the per-window verdict flickers too much

---

#### `sma_max` — SMA max (g)
**Default:** 2.0 g | Range: 0.5–5.0 g

A window **fails** if the mean SMA (signal magnitude area) exceeds this value.

SMA measures total wrist motion energy. Walking typically raises SMA to 1.3–2.0 g; vigorous gestures go higher.

- Set **lower** (1.3–1.5 g) to be more strict — walking will be excluded more reliably, but some energetic fidgeting may also fail
- Set **higher** (2.5–3.0 g) if the person fidgets vigorously and you're getting false negatives

---

#### `f_star_min_hz` — f* minimum (Hz)
**Default:** 4.0 Hz | Range: 0.5–10 Hz

A sample of `f*` (dominant gyro frequency) counts as "fidget-like" if it is at or above this threshold.

Fidgeting produces 3–10 Hz; walking produces 1–2 Hz (stride rate). The default of 4 Hz cleanly separates them.

- Set **lower** (2–3 Hz) if slow fidgets (gentle knee bounce, slow finger drum) are being missed
- Set **higher** (5–6 Hz) if walking is still triggering false positives

---

#### `f_star_frac` — f* fraction required
**Default:** 0.5 | Range: 0–1

What fraction of `f*` samples in a window must exceed `f_star_min_hz` for the window to pass the f* check.

At 1 Hz update rate and a 5-second window, there are ~5 f* samples per window. Default 0.5 means at least 3 of 5 must pass.

- Set **lower** (0.2–0.3) if fidgeting is intermittent within a window (bouts separated by 2-second pauses)
- Set **higher** (0.7–0.8) if you want the person to be fidgeting for most of the window before it counts

---

### Group 2: Voting — rolling majority

These control how windows are accumulated and scored.

---

#### `num_vote_windows` — Voting window count
**Default:** 5 | Range: 1–20

How many recent windows are kept in the voting deque. The fidget score is `passing_windows / num_vote_windows`.

- **Memory depth:** 5 windows × 5 s = 25 seconds of history
- Set **fewer** (2–3) for faster response to changes in behavior
- Set **more** (8–10) for a more stable, slowly-changing score

Changing this slider resizes the vote deque immediately, carrying over the most recent min(old, new) verdicts.

---

#### `min_votes` — Votes required
**Default:** 3 | Range: 1–20

The threshold for `fidget_score` to be considered "above threshold" is implicitly `min_votes / num_vote_windows`. However, the hysteresis layer operates directly on `fidget_score` as a continuous value — `min_votes` is documented for reference but the score-to-state logic is fully determined by `enter_score` and `exit_score`.

In practice, tuning `min_votes` in combination with `enter_score = min_votes / num_vote_windows` gives a clear semantic: "require at least N of the last M windows to pass."

---

### Group 3: Hysteresis — Schmitt-trigger

These control the state machine that converts the continuous `fidget_score` into the binary `fidget_state` output.

---

#### `enter_score` — Enter score
**Default:** 0.6 | Range: 0–1

`fidget_score` must rise to or above this value before the enter timer starts. At the default of 0.6 with 5 vote windows, this means 3/5 windows must have passed.

- Set **higher** (0.7–0.8) for stricter entry — fewer false positives, but more missed real fidgeting
- Set **lower** (0.4–0.5) for more sensitive entry

---

#### `enter_hold_s` — Enter hold (s)
**Default:** 3.0 s | Range: 0–30 s

Once `fidget_score ≥ enter_score`, the score must **stay** above the threshold for this many seconds before `fidget_state` flips to 1 (FIDGETING).

This prevents a single vigorous gesture or one lucky window from triggering the detector.

- Set **shorter** (1–2 s) if fidgeting onset is being detected too late
- Set **longer** (5–10 s) if single gestures are triggering the detector

---

#### `exit_score` — Exit score
**Default:** 0.2 | Range: 0–1

`fidget_score` must drop to or below this value before the exit timer starts. Must be meaningfully lower than `enter_score` (the gap is what gives the Schmitt trigger its stability).

- Set **higher** (0.3–0.4) if the state is slow to turn off after fidgeting stops
- Set **lower** (0.1) for a very strict exit condition — the person must clearly stop fidgeting before the state resets

---

#### `exit_hold_s` — Exit hold (s)
**Default:** 5.0 s | Range: 0–60 s

Once `fidget_score ≤ exit_score`, the score must stay below the threshold for this many seconds before `fidget_state` flips to 0 (IDLE).

This absorbs natural micro-pauses within a fidget episode. Real fidget bouts typically have 1–3 second pauses between them — setting exit_hold_s above 3 s ensures these pauses don't reset the detector.

- Set **shorter** (2–3 s) if you need the detector to reset quickly when fidgeting actually stops
- Set **longer** (8–15 s) if the person has long pauses mid-session that keep accidentally resetting the state

---

## Recommended starting points by scenario

### Gentle/subtle fidgeting (slow finger tap, soft knee bounce)
Lower the frequency threshold and loosen the fraction:
```
f_star_min_hz = 2.5
f_star_frac   = 0.3
sma_max       = 2.0  (unchanged)
```

### High-energy fidgeting mixed with walking
Tighten the frequency threshold:
```
f_star_min_hz = 5.0
sma_max       = 1.8   (tighter locomotion gate)
```

### Need faster detection (research timing sensitive)
Shorten windows and hold times:
```
window_s       = 3.0
num_vote_windows = 3
enter_hold_s   = 1.5
exit_hold_s    = 3.0
```

### Need very stable output (few transitions)
Longer windows, more votes, longer holds:
```
window_s         = 8.0
num_vote_windows = 7
min_votes        = 5
enter_hold_s     = 5.0
exit_hold_s      = 10.0
```

---

## Reading the debug panels

When tuning, watch all three classifier panels together:

**Row 9 — Per-window verdict:** Did each 5-second window pass both checks? This tells you whether the per-window thresholds (`sma_max`, `f_star_min_hz`, `f_star_frac`) are calibrated correctly for your activity.

**Row 8 — Fidget score:** The rolling fraction. This should be clearly above `enter_score` during fidgeting and clearly below `exit_score` during non-fidgeting. If there's overlap, the per-window thresholds need adjustment.

**Row 7 — Fidget state:** The final binary output. Count the false positives (state=1 when not fidgeting) and false negatives (state=0 when fidgeting) to guide your tuning direction.

---

## Resetting to defaults

Delete `backend/classifier/config.json` and restart the backend. All sliders will reset to their default values.
