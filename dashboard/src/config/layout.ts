// layout.ts — declare panels and their grid placement.
//
// This is the single file to edit when the user wants to:
//   - Move a panel      → change grid.col / grid.row
//   - Resize a panel    → change span values
//   - Add a new panel   → add one PanelConfig entry (zero component changes)
//   - Remove a panel    → delete its entry
//   - Reorder panels    → reorder the array
//
// Grid uses a 12-column CSS grid.  row/col values are passed directly to
// grid-column / grid-row CSS properties (e.g. "1 / span 6", "2 / span 1").

import type { PanelConfig } from "../types";

export const LAYOUT: PanelConfig[] = [
  // ── IMU overview ──────────────────────────────────────────────────────────
  {
    id: "accel",
    title: "Accelerometer (g)",
    component: "TimeSeries",
    streamIds: ["imu_acc.x", "imu_acc.y", "imu_acc.z"],
    grid: { col: "1 / span 12", row: "1 / span 1" },
  },
  {
    id: "gyro",
    title: "Gyroscope (°/s)",
    component: "TimeSeries",
    streamIds: ["imu_gyro.x", "imu_gyro.y", "imu_gyro.z"],
    grid: { col: "1 / span 12", row: "2 / span 1" },
  },

  // ── Feature panels (rows 3–6) ─────────────────────────────────────────────
  {
    id: "sma",
    title: "SMA — Signal Magnitude Area (g)",
    component: "TimeSeries",
    streamIds: ["feature.sma"],
    grid: { col: "1 / span 12", row: "3 / span 1" },
  },
  {
    id: "dom_freq_gyro",
    title: "f* — Dominant frequency of gyro (Hz)",
    component: "TimeSeries",
    streamIds: ["feature.dom_freq_gyro"],
    grid: { col: "1 / span 12", row: "4 / span 1" },
  },
  {
    id: "accel_gyro_ratio",
    title: "a/g — Rotation dominance (gyro/accel)",
    component: "TimeSeries",
    streamIds: ["feature.accel_gyro_ratio"],
    grid: { col: "1 / span 12", row: "5 / span 1" },
  },
  {
    id: "repetition",
    title: "rep — Repetition strength [0–1]",
    component: "TimeSeries",
    streamIds: ["feature.repetition"],
    grid: { col: "1 / span 12", row: "6 / span 1" },
  },

  // ── Classifier panels (rows 7–9) ─────────────────────────────────────────
  {
    id: "fidget_state",
    title: "Fidget state (0 = idle / 1 = fidgeting)",
    component: "TimeSeries",
    streamIds: ["classifier.fidget_state"],
    grid: { col: "1 / span 12", row: "7 / span 1" },
  },
  {
    id: "fidget_score",
    title: "Fidget score (0–1, rolling vote fraction)",
    component: "TimeSeries",
    streamIds: ["classifier.fidget_score"],
    grid: { col: "1 / span 12", row: "8 / span 1" },
  },
  {
    id: "window_verdict",
    title: "Per-window verdict — debug (0/1)",
    component: "TimeSeries",
    streamIds: ["classifier.window_verdict"],
    grid: { col: "1 / span 12", row: "9 / span 1" },
  },

  // ── Per-channel panels (rows 10–15) ───────────────────────────────────────
  {
    id: "ax",
    title: "ax — Accel X (g)",
    component: "TimeSeries",
    streamIds: ["imu_acc.x"],
    grid: { col: "1 / span 12", row: "10 / span 1" },
  },
  {
    id: "ay",
    title: "ay — Accel Y (g)",
    component: "TimeSeries",
    streamIds: ["imu_acc.y"],
    grid: { col: "1 / span 12", row: "11 / span 1" },
  },
  {
    id: "az",
    title: "az — Accel Z (g)",
    component: "TimeSeries",
    streamIds: ["imu_acc.z"],
    grid: { col: "1 / span 12", row: "12 / span 1" },
  },
  {
    id: "gx",
    title: "gx — Gyro X (°/s)",
    component: "TimeSeries",
    streamIds: ["imu_gyro.x"],
    grid: { col: "1 / span 12", row: "13 / span 1" },
  },
  {
    id: "gy",
    title: "gy — Gyro Y (°/s)",
    component: "TimeSeries",
    streamIds: ["imu_gyro.y"],
    grid: { col: "1 / span 12", row: "14 / span 1" },
  },
  {
    id: "gz",
    title: "gz — Gyro Z (°/s)",
    component: "TimeSeries",
    streamIds: ["imu_gyro.z"],
    grid: { col: "1 / span 12", row: "15 / span 1" },
  },
];
