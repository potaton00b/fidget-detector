// RecordControls.tsx — Record / Stop button for the Live tab.
// Rendered inside the ConnectionStatus header strip.

import { useState, useCallback } from "react";
import { sendControl, sendControlAndWait } from "../data/control";
import { LabelModal } from "./LabelModal";

export function RecordControls() {
  const [recording, setRecording] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const handleClick = useCallback(async () => {
    if (!recording) {
      const resp = await sendControlAndWait(
        { type: "recorder_start" },
        "recorder_started",
      );
      setRecording(true);
      // Store the recording_id in case we need it; captured on stop
      void resp;
    } else {
      const resp = await sendControlAndWait(
        { type: "recorder_stop" },
        "recorder_stopped",
      );
      setRecording(false);
      setPendingId(resp.id as string);
    }
  }, [recording]);

  const handleSave = useCallback(
    (label: "fidgeting" | "non_fidgeting", notes: string) => {
      if (!pendingId) return;
      sendControl({ type: "recorder_annotate", recording_id: pendingId, label, notes });
      setPendingId(null);
    },
    [pendingId],
  );

  return (
    <>
      <button
        className={`record-btn${recording ? " record-btn--active" : ""}`}
        onClick={() => { void handleClick(); }}
      >
        {recording ? "■ Stop" : "● Record"}
      </button>
      {pendingId !== null && (
        <LabelModal onSave={handleSave} onCancel={() => setPendingId(null)} />
      )}
    </>
  );
}
