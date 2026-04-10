// streams.ts — declare every stream the dashboard can plot.
//
// To add a new stream (e.g. a derived magnitude from the Python backend):
//   1. The Python processor emits a SensorBatch with a new sensor_type string.
//   2. Add one StreamConfig entry here pointing at that sensor_type + channel.
//   3. Add the stream id to a panel in layout.ts.
//   Zero component changes needed.

import type { StreamConfig } from "../types";

export const STREAMS: StreamConfig[] = [
  // ── Accelerometer ─────────────────────────────────────────────────────────
  {
    id: "imu_acc.x",
    label: "ax",
    unit: "g",
    color: "#000000",
    source: { sensor_type: "imu_acc", channel: 0 },
  },
  {
    id: "imu_acc.y",
    label: "ay",
    unit: "g",
    color: "#555555",
    source: { sensor_type: "imu_acc", channel: 1 },
  },
  {
    id: "imu_acc.z",
    label: "az",
    unit: "g",
    color: "#aaaaaa",
    source: { sensor_type: "imu_acc", channel: 2 },
  },

  // ── Gyroscope ─────────────────────────────────────────────────────────────
  {
    id: "imu_gyro.x",
    label: "gx",
    unit: "°/s",
    color: "#000000",
    source: { sensor_type: "imu_gyro", channel: 0 },
  },
  {
    id: "imu_gyro.y",
    label: "gy",
    unit: "°/s",
    color: "#555555",
    source: { sensor_type: "imu_gyro", channel: 1 },
  },
  {
    id: "imu_gyro.z",
    label: "gz",
    unit: "°/s",
    color: "#aaaaaa",
    source: { sensor_type: "imu_gyro", channel: 2 },
  },

  // ── Feature streams ───────────────────────────────────────────────────────
  {
    id: "feature.sma",
    label: "SMA",
    unit: "g",
    color: "#000000",
    source: { sensor_type: "feature_sma", channel: 0 },
  },
  {
    id: "feature.dom_freq_gyro",
    label: "f*",
    unit: "Hz",
    color: "#000000",
    source: { sensor_type: "feature_dom_freq_gyro", channel: 0 },
  },
  {
    id: "feature.accel_gyro_ratio",
    label: "a/g",
    unit: "",
    color: "#000000",
    source: { sensor_type: "feature_accel_gyro_ratio", channel: 0 },
  },
  {
    id: "feature.repetition",
    label: "rep",
    unit: "",
    color: "#000000",
    source: { sensor_type: "feature_repetition", channel: 0 },
  },

  // ── Classifier streams ────────────────────────────────────────────────────
  {
    id: "classifier.window_verdict",
    label: "verdict",
    unit: "",
    color: "#000000",
    source: { sensor_type: "classifier_window_verdict", channel: 0 },
  },
  {
    id: "classifier.fidget_score",
    label: "score",
    unit: "",
    color: "#000000",
    source: { sensor_type: "classifier_fidget_score", channel: 0 },
  },
  {
    id: "classifier.fidget_state",
    label: "state",
    unit: "",
    color: "#000000",
    source: { sensor_type: "classifier_fidget_state", channel: 0 },
  },
];

/** Lookup map for O(1) stream resolution in the data layer */
export const STREAM_BY_ID = new Map(STREAMS.map((s) => [s.id, s]));
