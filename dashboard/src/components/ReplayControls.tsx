// ReplayControls.tsx — episode list + transport controls for the Replay tab.
//
// Layout: transport bar (play/pause/restart/stop + progress) on top,
// then a scrollable episode table below.

import { useState, useEffect, useCallback, useSyncExternalStore } from "react";
import { sendControl, sendControlAndWait, onControlMessage } from "../data/control";
import { getReplayStatus, subscribe as subscribeMode } from "../state/appMode";

interface Recording {
  id: string;
  started_at: number;
  duration_ms: number;
  label: string | null;
  notes: string;
}

export function ReplayControls() {
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const replayStatus = useSyncExternalStore(subscribeMode, getReplayStatus);

  const fetchRecordings = useCallback(() => {
    sendControlAndWait({ type: "recordings_list" }, "recordings_list").then(
      (resp) => setRecordings((resp.recordings as Recording[]) ?? []),
    );
  }, []);

  useEffect(() => {
    fetchRecordings();
    // Refresh list whenever a new recording is annotated
    const unsub = onControlMessage((msg) => {
      if (msg.type === "ok" || msg.type === "recorder_stopped") {
        fetchRecordings();
      }
    });
    return unsub;
  }, [fetchRecordings]);

  const { recording_id, playing, paused, position_ms, duration_ms } = replayStatus;
  const progress = duration_ms > 0 ? (position_ms / duration_ms) * 100 : 0;

  return (
    <div className="replay-controls">
      {/* Transport bar */}
      <div className="replay-transport">
        <button
          className={`transport-btn${playing ? " transport-btn--active" : ""}`}
          onClick={() => sendControl({ type: "replay_play" })}
          title="Play"
        >
          ▶
        </button>
        <button
          className={`transport-btn${paused ? " transport-btn--active" : ""}`}
          onClick={() => sendControl({ type: "replay_pause" })}
          title="Pause"
        >
          ⏸
        </button>
        <button
          className="transport-btn"
          onClick={() => sendControl({ type: "replay_restart" })}
          title="Restart from beginning"
        >
          ⏮
        </button>
        <button
          className="transport-btn"
          onClick={() => sendControl({ type: "replay_stop" })}
          title="Stop"
        >
          ■
        </button>
        <div className="replay-progress-bar">
          <div
            className="replay-progress-fill"
            style={{ width: `${Math.min(progress, 100)}%` }}
          />
        </div>
        <span className="replay-time">
          {(position_ms / 1000).toFixed(1)}s / {(duration_ms / 1000).toFixed(1)}s
        </span>
      </div>

      {/* Episode table */}
      {recordings.length === 0 ? (
        <div className="replay-empty">No recordings yet — switch to Live tab to record.</div>
      ) : (
        <table className="recording-list">
          <thead>
            <tr>
              <th>Time</th>
              <th>Label</th>
              <th>Duration</th>
              <th>Notes</th>
            </tr>
          </thead>
          <tbody>
            {recordings.map((r) => (
              <tr
                key={r.id}
                className={`recording-row${recording_id === r.id ? " recording-row--active" : ""}`}
                onClick={() => sendControl({ type: "replay_load", recording_id: r.id })}
              >
                <td>{new Date(r.started_at).toLocaleTimeString()}</td>
                <td>{r.label ?? "—"}</td>
                <td>{(r.duration_ms / 1000).toFixed(1)}s</td>
                <td className="recording-notes">{r.notes || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
