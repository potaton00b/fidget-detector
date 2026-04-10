// types.ts — shared type definitions.
//
// SensorBatch mirrors the Pydantic model in backend/schemas.py.
// StreamConfig and PanelConfig drive the modular layout system.

export interface SensorBatch {
  type: "sensor_batch";
  timezone_offset_hours: number;
  device_id: string;
  sensor_type: string;
  timestamps_ms: number[];
  samples: number[][];
}

export interface StreamConfig {
  /** Unique id, e.g. "imu_acc.x" */
  id: string;
  /** Short axis label shown in the chart legend */
  label: string;
  /** Physical unit shown on the y-axis */
  unit: string;
  /** Line color — high-contrast grayscale by default */
  color: string;
  /** Which sensor type + channel index this stream reads from */
  source: {
    sensor_type: string;
    channel: number;
  };
}

export type PanelComponent = "TimeSeries";

export interface PanelConfig {
  id: string;
  title: string;
  component: PanelComponent;
  /** IDs from STREAMS that this panel should plot */
  streamIds: string[];
  /** CSS grid placement — col and row values for grid-column / grid-row */
  grid: { col: string; row: string };
}
