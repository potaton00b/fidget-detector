// appMode.ts — singleton tracking the current tab and replay status.
//
// Pattern mirrors dataStore.ts: plain module state + subscribe().
// Switching tabs sends mode_set to the backend and resets ring buffers.

import { sendControl, onControlMessage } from "../data/control";
import { resetBuffers } from "../data/dataStore";

export type AppTab = "live" | "replay" | "settings";

export interface ReplayStatus {
  recording_id: string | null;
  playing: boolean;
  paused: boolean;
  position_ms: number;
  duration_ms: number;
}

const _defaultReplayStatus: ReplayStatus = {
  recording_id: null,
  playing: false,
  paused: false,
  position_ms: 0,
  duration_ms: 0,
};

let _tab: AppTab = "live";
let _replayStatus: ReplayStatus = { ..._defaultReplayStatus };

const _listeners = new Set<() => void>();

function _notify(): void {
  _listeners.forEach((fn) => fn());
}

export function getTab(): AppTab {
  return _tab;
}

export function getReplayStatus(): ReplayStatus {
  return _replayStatus;
}

export function setTab(tab: AppTab): void {
  if (_tab === tab) return;
  _tab = tab;
  // "settings" is a front-end-only tab; the backend mode stays unchanged
  if (tab === "live" || tab === "replay") {
    sendControl({ type: "mode_set", mode: tab });
    resetBuffers();
  }
  _notify();
}

/** Subscribe to tab or replay-status changes. Returns an unsubscribe fn. */
export function subscribe(fn: () => void): () => void {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

// Keep replay status in sync with server push messages
onControlMessage((msg) => {
  if (msg.type === "replay_status") {
    _replayStatus = {
      recording_id: (msg.recording_id as string | null) ?? null,
      playing: Boolean(msg.playing),
      paused: Boolean(msg.paused),
      position_ms: Number(msg.position_ms ?? 0),
      duration_ms: Number(msg.duration_ms ?? 0),
    };
    _notify();
  }
});
