// dataStore.ts — ring buffers for every declared stream.
//
// The store is a singleton.  Components subscribe via useStream().
// Data arrives from the WebSocket via onBatch(); ring buffers are updated
// in-place and a version counter triggers React re-renders.
//
// uPlot receives direct references to the time/value arrays and redraws at
// requestAnimationFrame rate — React is NOT in the hot path.

import { STREAMS } from "../config/streams";
import type { SensorBatch } from "../types";

// 30 s × 25 Hz = 750 samples; 2000 gives comfortable headroom for bursts
const BUFFER_SIZE = 2000;

export interface StreamBuffer {
  /** Unix milliseconds timestamps, length up to BUFFER_SIZE */
  times: Float64Array;
  /** Sensor values matching each timestamp */
  values: Float64Array;
  /** Index of the next write position (ring pointer) */
  head: number;
  /** How many valid samples are in the buffer (capped at BUFFER_SIZE) */
  count: number;
}

// ── Internal state ─────────────────────────────────────────────────────────

const _buffers = new Map<string, StreamBuffer>();
const _listeners = new Set<() => void>();
let _version = 0;
let _paused = false;

// Per-stream sample counter for the samples/sec display
const _sampleCounts = new Map<string, { total: number; windowStart: number; rate: number }>();

function _getOrCreate(id: string): StreamBuffer {
  let buf = _buffers.get(id);
  if (!buf) {
    buf = {
      times: new Float64Array(BUFFER_SIZE),
      values: new Float64Array(BUFFER_SIZE),
      head: 0,
      count: 0,
    };
    _buffers.set(id, buf);
  }
  return buf;
}

// Pre-create all declared streams so the chart always has a buffer reference
for (const s of STREAMS) {
  _getOrCreate(s.id);
  _sampleCounts.set(s.id, { total: 0, windowStart: Date.now(), rate: 0 });
}

// ── Pause API ───────────────────────────────────────────────────────────────

export function isPaused(): boolean {
  return _paused;
}

export function togglePause(): void {
  _paused = !_paused;
  // Bump version so subscribers (ConnectionStatus) re-render to update the button label
  _version++;
  _listeners.forEach((fn) => fn());
}

// ── Public API ──────────────────────────────────────────────────────────────

/** Called by connection.ts for every incoming SensorBatch */
export function onBatch(batch: SensorBatch): void {
  // Drop incoming data while paused so charts freeze in place.
  // The WebSocket stays open; samples are simply not written to any buffer.
  // On unpause, new samples resume from the current ring buffer state and
  // gradually push the frozen data off the left edge of the rolling window.
  if (_paused) return;
  // Find streams that source from this sensor_type
  const matching = STREAMS.filter(
    (s) => s.source.sensor_type === batch.sensor_type,
  );
  if (matching.length === 0) return;

  for (let i = 0; i < batch.timestamps_ms.length; i++) {
    const t = batch.timestamps_ms[i];
    const row = batch.samples[i];

    for (const stream of matching) {
      const val = row[stream.source.channel];
      if (val === undefined) continue;

      const buf = _getOrCreate(stream.id);
      buf.times[buf.head] = t;
      buf.values[buf.head] = val;
      buf.head = (buf.head + 1) % BUFFER_SIZE;
      if (buf.count < BUFFER_SIZE) buf.count++;

      // Update sample rate counter
      const ctr = _sampleCounts.get(stream.id)!;
      ctr.total++;
      const elapsed = (Date.now() - ctr.windowStart) / 1000;
      if (elapsed >= 1) {
        ctr.rate = Math.round(ctr.total / elapsed);
        ctr.total = 0;
        ctr.windowStart = Date.now();
      }
    }
  }

  _version++;
  _listeners.forEach((fn) => fn());
}

/**
 * Returns two sorted arrays [times, values] ready for uPlot.
 * The ring buffer is unwrapped so samples are in chronological order.
 */
export function getBuffer(id: string): [Float64Array, Float64Array] {
  const buf = _buffers.get(id);
  if (!buf || buf.count === 0) {
    return [new Float64Array(0), new Float64Array(0)];
  }

  const n = buf.count;
  const out_t = new Float64Array(n);
  const out_v = new Float64Array(n);

  if (n < BUFFER_SIZE || buf.head === 0) {
    // Buffer not yet wrapped, or head is at 0 (rare alignment)
    const start = buf.count < BUFFER_SIZE ? 0 : buf.head;
    for (let i = 0; i < n; i++) {
      const idx = (start + i) % BUFFER_SIZE;
      out_t[i] = buf.times[idx];
      out_v[i] = buf.values[idx];
    }
  } else {
    // Unwrap the ring: oldest sample is at buf.head
    for (let i = 0; i < n; i++) {
      const idx = (buf.head + i) % BUFFER_SIZE;
      out_t[i] = buf.times[idx];
      out_v[i] = buf.values[idx];
    }
  }

  return [out_t, out_v];
}

/** Current samples/sec for a given stream (updated ~1 Hz) */
export function getSampleRate(id: string): number {
  return _sampleCounts.get(id)?.rate ?? 0;
}

/**
 * Clear all ring buffers and reset sample-rate counters.
 * Called when switching tabs or on a source_reset message from the backend.
 */
export function resetBuffers(): void {
  for (const buf of _buffers.values()) {
    buf.head = 0;
    buf.count = 0;
  }
  for (const ctr of _sampleCounts.values()) {
    ctr.total = 0;
    ctr.windowStart = Date.now();
    ctr.rate = 0;
  }
  _version++;
  _listeners.forEach((fn) => fn());
}

/** Subscribe to store updates.  Returns an unsubscribe function. */
export function subscribe(fn: () => void): () => void {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

/** Monotonically increasing — used by useSyncExternalStore as the snapshot */
export function getVersion(): number {
  return _version;
}
