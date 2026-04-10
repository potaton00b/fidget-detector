# The science

## What is fidgeting?

Fidgeting refers to small, repetitive, self-regulatory movements — tapping fingers, twirling a pen, bouncing a knee, rubbing hands. It is typically:

- **Low-amplitude** (small motion, not locomotion)
- **High-frequency** (3–10 Hz, versus walking at 1–2 Hz)
- **Repetitive / periodic** (regular rhythm, versus single gestures like a punch or wave)
- **Rotation-dominant** (wrist/finger rotation, versus translation-dominant arm swings)

The four features in this system each capture one of these dimensions.

---

## Signal source: IMU

The EmotiBit streams two IMU channels at ~60 Hz from a wrist-worn sensor:

**Accelerometer** (`imu_acc`) — measures the total force on the wrist in three axes (x, y, z), reported in **g** (gravitational units, 1 g = 9.81 m/s²). At rest, the accelerometer reads approximately 1 g pointing downward (gravity). Motion adds to this baseline.

**Gyroscope** (`imu_gyro`) — measures rotational velocity in three axes in **°/s** (degrees per second). At rest, it reads near zero. Finger tapping or wrist rotation produces large signals here without necessarily producing large accelerometer signals.

---

## Feature 1: SMA — Signal Magnitude Area

**Sensor:** accelerometer
**Output:** `feature_sma`, ~60 Hz
**Unit:** g (gravitational units)

**Formula:**
```
mag(t) = sqrt(ax² + ay² + az²)
SMA = mean(mag[t-24 : t])   over 25 samples (~1 second)
```

**What it measures:** Total motion energy — how much the wrist is moving overall, regardless of direction.

**Why it works for fidgeting:**
- Still: SMA ≈ 1.0 g (only gravity)
- Fidgeting (wrist/finger): SMA ≈ 1.0–1.5 g (small motions on top of gravity)
- Walking: SMA ≈ 1.3–2.0 g (body oscillation adds to gravity)
- Vigorous gestures: SMA > 2.0 g

The classifier uses SMA to **exclude** high-intensity movement: if SMA is above the threshold (default 2.0 g), the window fails — we're probably walking or doing something vigorous, not fidgeting.

**Why not just SMA alone?** SMA cannot distinguish seated fidgeting from seated stillness at rest — both can have SMA ≈ 1.0 g. f* handles that discrimination.

---

## Feature 2: f* — Dominant Frequency

**Sensor:** gyroscope
**Output:** `feature_dom_freq_gyro`, ~1 Hz
**Unit:** Hz

**Formula:**
```
mag(t) = sqrt(gx² + gy² + gz²)   for each sample
window = last 50 samples (~2 s at 25 Hz)

centered = window - mean(window)
windowed = centered × hanning(50)          # reduce spectral leakage
spectrum = |FFT(windowed)|
freqs = [0, 0.5, 1.0, ..., 12.5] Hz       # 50 samples, 25 Hz → 26 bins

f* = freqs[argmax(spectrum)]
```

**What it measures:** The single frequency that dominates the gyroscope signal over the last 2 seconds. Essentially: "what rate is the wrist rotating at right now?"

**Why Hann window?** Without windowing, FFT assumes the signal is periodic at exactly the window boundaries, causing spectral leakage that smears energy across many bins. The Hann window tapers the signal to zero at both ends, concentrating the spectral peak sharply at the true frequency.

**Why mean-center first?** To remove DC offset. A non-zero mean creates a large spike at 0 Hz that would otherwise dominate the spectrum.

**Why gyroscope, not accelerometer?** Gyroscope captures rotational motion (finger twirl, wrist rock) without the 1 g gravity floor that dominates the accelerometer. Finger tapping produces strong gyroscope signals even when the wrist barely translates.

**Interpretation:**
| Scenario | f* |
|----------|-----|
| Sitting still | 0–1 Hz (noise floor) |
| Fidgeting (finger tap, pen spin) | **4–10 Hz** |
| Walking | 1–2 Hz (stride rate ~1 Hz, arm swing ~2 Hz) |
| Shaking head vigorously | 3–5 Hz |

The classifier checks whether f* is above 4 Hz for at least 50% of samples in a window.

---

## Feature 3: a/g — Rotation Dominance

**Sensor:** accelerometer + gyroscope
**Output:** `feature_accel_gyro_ratio`, ~60 Hz
**Unit:** dimensionless

**Formula:**
```
accel_mag(t) = sqrt(ax² + ay² + az²)
gyro_mag_rad(t) = sqrt((gx·π/180)² + (gy·π/180)² + (gz·π/180)²)
  # converting °/s → rad/s before squaring so units are comparable

mean_accel = mean(accel_mag[t-24:t])    # 1-second window
mean_gyro = mean(gyro_mag_rad[t-24:t])

a/g = mean_gyro / max(mean_accel, 0.001)   # gyro in numerator
```

**Unit normalization:** At typical wrist-motion speeds, 1 rad/s ≈ 1 g in magnitude terms. By converting gyro from °/s to rad/s (dividing by ~57), the two signals are on a comparable "human-motion" scale, and the ratio becomes interpretable.

**What it measures:** Whether current motion is dominated by rotation (finger/wrist) or translation (arm swing, punch).

**Interpretation:**
| Scenario | a/g ratio |
|----------|-----------|
| Sitting still | ~0.0 (near zero — no rotation) |
| Punching / arm swing | ~0.1–0.3 (translation-dominant) |
| Fidgeting (wrist rotation, finger tap) | ~0.5–1.5 |
| Walking with arm swing | ~1.5–2.5 |

Note: a/g overlaps between fidgeting and walking. It is **not used by the classifier** for this reason — f* is the primary discriminator between those two. a/g is kept on the dashboard as a diagnostic signal.

---

## Feature 4: rep — Repetition Strength

**Sensor:** gyroscope
**Output:** `feature_repetition`, ~1 Hz
**Unit:** dimensionless [0, 1]

**Formula:**
```
(same FFT steps as f*, using same 50-sample Hann-windowed gyro magnitude)

peak_power = max(spectrum)
total_power = sum(spectrum)

rep = peak_power / total_power
```

**What it measures:** How much of the total spectral power is concentrated in a single frequency — i.e., how *periodic* (rhythmic) the motion is, regardless of which frequency dominates.

- rep = 1.0: all energy at one frequency (perfect metronome)
- rep = 0.3–0.7: typical fidgeting or walking (dominant frequency with harmonics and jitter)
- rep < 0.15: noise floor, random gestures, or stillness

**Difference from f*:** f* tells you *what* frequency is dominant; rep tells you *how dominant* that frequency is. A random flail might have the same f* as a pen spin, but a much lower rep.

**Why rep is not in the classifier (yet):** Even at rest, random noise from the gyroscope can produce spectral peaks that push rep above 0.15, causing spurious variability. The signal is noisy at low motion amplitudes. It is kept as a dashboard graph for future use as the system matures.

---

## Classifier: three-layer debouncing

### Why three layers?

A single threshold check would produce a binary output that flickers every 5 seconds. This is unusable for most applications — you'd get dozens of on/off transitions per minute. Three layers progressively smooth the signal:

```
Raw feature values (f*, SMA)
    └─ Layer 1: Per-window AND gate      — noise rejection
         └─ Layer 2: Rolling vote         — smoothing over time
              └─ Layer 3: Hysteresis      — debouncing transitions
```

---

### Layer 1: Per-window AND gate

Every 5 seconds (default), a window closes and two checks run:

```
sma_check   = mean(SMA in window) < sma_max
fstar_check = fraction(f* ≥ f_star_min_hz) ≥ f_star_frac

verdict = sma_check AND fstar_check
```

**Why AND?** Fidgeting must satisfy both constraints simultaneously:
- `sma_check` confirms we're not walking or doing something vigorous
- `fstar_check` confirms we're making rapid, repetitive motion

Either condition alone generates too many false positives:
- SMA alone passes whenever the person is seated, even if still
- f* alone passes during walking (stride produces 1–2 Hz, but the fraction check at 4 Hz should filter that)

**`f_star_frac` explained:** f* updates at ~1 Hz, so a 5-second window contains ~5 f* values. Setting `f_star_frac = 0.5` means at least 3 of those 5 must be ≥ 4 Hz. This tolerates brief pauses mid-fidget while not passing windows where the person only fidgeted for 1 second out of 5.

---

### Layer 2: Rolling vote

A deque of the last `num_vote_windows` verdicts (default: 5 windows = 25 seconds of history).

```
fidget_score = sum(deque) / num_vote_windows
```

If 3 of the last 5 windows passed, score = 0.6. The score is a continuous 0–1 value that the hysteresis layer operates on.

**Why not just check `sum ≥ min_votes`?** Using a continuous score gives the hysteresis layer more information than a simple boolean. A score of 0.8 (4/5 windows) warrants faster entry than 0.6 (3/5), which is captured by the hold duration.

---

### Layer 3: Schmitt-trigger hysteresis

A two-state machine: `IDLE` (0) ↔ `FIDGETING` (1).

```
IDLE → FIDGETING:
    Score must stay ≥ enter_score (default 0.6)
    for at least enter_hold_s seconds (default 3 s)
    before flipping to FIDGETING.

FIDGETING → IDLE:
    Score must stay ≤ exit_score (default 0.2)
    for at least exit_hold_s seconds (default 5 s)
    before flipping to IDLE.
```

This is a "Schmitt trigger" — named after the electronic comparator circuit — because the entry and exit thresholds are different. Without the gap between thresholds (0.6 to enter, 0.2 to exit), the state would oscillate rapidly whenever the score hovers near the threshold.

**Why asymmetric hold times?**

- Entry hold (3 s): Prevents a single vigorous gesture or one lucky window from triggering FIDGETING. We want multiple consecutive windows to pass before declaring a session.

- Exit hold (5 s): Prevents natural micro-pauses from ending a session. Real fidget episodes have rest breaks of 1–3 seconds between bouts. A 5-second hold absorbs these pauses and keeps the state stable.

**Visual intuition:**

```
score:  0.0──0.3──0.6────1.0────1.0──0.6────0.2──0.0──0.0──0.0──0.0
                   ▲              ▲    ▲              ▲
                   enter_score    │    exit: score    exit_score
                                  │    drops but hold
                   3s hold starts │    not elapsed yet
                                  │
                               state → FIDGETING (hold elapsed)

state:  0    0    0    0    0    1    1    1    1    1    1    0
                                 ▲                             ▲
                            flip after 3s                flip after 5s
                            of score ≥ 0.6               of score ≤ 0.2
```

---

## Why these four features are enough

| What we need to detect | Feature that captures it |
|------------------------|--------------------------|
| Not vigorous locomotion | SMA < threshold |
| High-frequency repetitive motion | f* ≥ 4 Hz for ≥ 50% of window |
| Context: rotation vs. translation | a/g (diagnostic, not in classifier) |
| How periodic / rhythmic | rep (diagnostic, not in classifier) |

The two classifier features (SMA + f*) together define a region in feature space that captures seated wrist/finger fidgeting while excluding walking, stillness, and vigorous gestures. This is the minimal sufficient set for the current prototype.

---

## Sample rate and windowing

The EmotiBit emits IMU data in ~1-second bursts of ~25–60 raw samples. Each burst for a single axis (e.g., all GX values) arrives in **one UDP packet** with all samples sharing a single device timestamp.

This means time-based window checks ("accumulate 2 seconds of data") cannot be used reliably — all samples in a burst appear to have the same timestamp, so a time span check might never see the expected range.

All windows in this system use **sample counts** instead:
- SMA, a/g: 25 samples ≈ 1 s at 25 Hz
- f*, rep: 50 samples ≈ 2 s at 25 Hz

The FFT in f* and rep uses a **hardcoded sample rate of 25 Hz** (the nominal EmotiBit IMU rate) to compute the frequency axis. This is accurate enough for 1 Hz resolution bins at this window size.
