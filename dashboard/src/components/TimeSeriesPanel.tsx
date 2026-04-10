// TimeSeriesPanel.tsx — uPlot multi-series time-series chart.
//
// Takes a list of stream IDs, pulls their ring buffers, and renders them
// with uPlot.  Redraws on every data store update via useStoreVersion().
// uPlot renders directly to a canvas; React only manages the mount/unmount
// lifecycle.

import { useRef, useEffect, useCallback } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import { STREAM_BY_ID } from "../config/streams";
import { getBuffer } from "../data/dataStore";
import { useStoreVersion } from "../data/useStream";

interface Props {
  streamIds: string[];
}

// Rolling window: keep the last N samples (30 s × 25 Hz = 750; 50 Hz headroom → 1500)
// We trim by sample count, NOT by absolute timestamp, because EmotiBit timestamps
// are milliseconds since device boot — they are NOT Unix timestamps and cannot be
// compared against Date.now().
const WINDOW_SAMPLES = 750;

function buildOptions(
  streamIds: string[],
  width: number,
  height: number,
): uPlot.Options {
  const series: uPlot.Series[] = [
    // x-axis series (time) — uPlot always needs this as first entry
    {},
    // one series per stream
    ...streamIds.map((id) => {
      const cfg = STREAM_BY_ID.get(id);
      return {
        label: cfg?.label ?? id,
        stroke: cfg?.color ?? "#000",
        width: 1.5,
      } satisfies uPlot.Series;
    }),
  ];

  return {
    width,
    height,
    series,
    scales: {
      x: { time: false }, // timestamps are ms integers, not JS Date seconds
    },
    axes: [
      {
        // x-axis: show relative seconds from the oldest visible sample
        // (EmotiBit timestamps are ms since device boot, not Unix time)
        values: (_u, vals) =>
          vals.map((v) => {
            if (v == null) return "";
            return `${(v / 1000).toFixed(1)}s`;
          }),
        stroke: "#000",
        grid: { stroke: "#e0e0e0" },
      },
      {
        stroke: "#000",
        grid: { stroke: "#e0e0e0" },
      },
    ],
    cursor: { show: false },
    legend: { show: true },
  };
}

export function TimeSeriesPanel({ streamIds }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);

  // Re-render when new data arrives
  useStoreVersion();

  const getPlotData = useCallback((): uPlot.AlignedData => {
    if (streamIds.length === 0) return [new Float64Array(0)];

    // Use the first stream's timestamps as the shared x axis.
    // All IMU channels in a batch share the same timestamps, so this is fine.
    const [refTimes] = getBuffer(streamIds[0]);

    const data: Float64Array[] = [refTimes];
    for (const id of streamIds) {
      const [, vals] = getBuffer(id);
      data.push(vals);
    }
    return data as uPlot.AlignedData;
  }, [streamIds]);

  // Create uPlot instance once on mount
  useEffect(() => {
    if (!containerRef.current) return;
    const { width } = containerRef.current.getBoundingClientRect();
    const height = 200;

    const plot = new uPlot(
      buildOptions(streamIds, width || 600, height),
      getPlotData(),
      containerRef.current,
    );
    plotRef.current = plot;

    return () => {
      plot.destroy();
      plotRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streamIds.join(",")]);

  // Update data on every store version bump (new samples arrived)
  useEffect(() => {
    const plot = plotRef.current;
    if (!plot) return;

    const data = getPlotData();

    // Trim to rolling window by sample count.
    // EmotiBit timestamps are ms-since-boot, not Unix time, so we cannot
    // compare them against Date.now() — trim by count instead.
    const times = data[0] as Float64Array;
    const start = Math.max(0, times.length - WINDOW_SAMPLES);

    const trimmed = data.map((arr) =>
      (arr as Float64Array).slice(start),
    ) as uPlot.AlignedData;

    plot.setData(trimmed);
  });

  return <div ref={containerRef} className="timeseries-container" />;
}
