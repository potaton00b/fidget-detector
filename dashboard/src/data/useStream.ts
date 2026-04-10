// useStream.ts — React hook that re-renders when the data store updates.
//
// Uses useSyncExternalStore so React can safely batch or skip renders.
// The component using this hook will re-render whenever any new batch
// arrives, then pull the latest buffer snapshot for its own streams.

import { useSyncExternalStore } from "react";
import { subscribe, getVersion, getBuffer, getSampleRate } from "./dataStore";

/** Returns the current version number — panels re-render on change */
export function useStoreVersion(): number {
  return useSyncExternalStore(subscribe, getVersion, getVersion);
}

/**
 * Returns [times, values] for a single stream id.
 * The arrays are always in chronological order, ready for uPlot.
 */
export function useStreamBuffer(
  id: string,
): [Float64Array, Float64Array] {
  useStoreVersion(); // subscribe; re-renders when any batch arrives
  return getBuffer(id);
}

/** Samples/sec counter (updated ~1 Hz) for the status display */
export function useStreamRate(id: string): number {
  useStoreVersion();
  return getSampleRate(id);
}
