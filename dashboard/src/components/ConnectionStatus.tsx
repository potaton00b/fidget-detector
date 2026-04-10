// ConnectionStatus.tsx — header strip showing WS state and samples/sec.
//
// This is the primary observability widget: if a stream stops delivering
// samples, the rate counter drops to 0 immediately.

import { useState, useEffect } from "react";
import { onStateChange, getConnectionState } from "../data/connection";
import { useStreamRate, useStoreVersion } from "../data/useStream";
import { isPaused, togglePause } from "../data/dataStore";
import { STREAMS } from "../config/streams";
import { RecordControls } from "./RecordControls";

function StreamRates() {
  return (
    <div className="stream-rates">
      {STREAMS.map((s) => (
        <StreamRateItem key={s.id} id={s.id} label={s.label} />
      ))}
    </div>
  );
}

function StreamRateItem({ id, label }: { id: string; label: string }) {
  const rate = useStreamRate(id);
  return (
    <span className="rate-item">
      {label}: {rate} Hz
    </span>
  );
}

export function ConnectionStatus() {
  const [state, setState] = useState(getConnectionState);
  useStoreVersion(); // re-render when pause state changes

  useEffect(() => {
    return onStateChange(setState);
  }, []);

  const stateLabel =
    state === "connected"
      ? "● Connected"
      : state === "connecting"
        ? "○ Connecting…"
        : "✕ Disconnected";

  const paused = isPaused();

  return (
    <header className={`connection-status${paused ? " paused" : ""}`}>
      <span className={`ws-state ws-state--${state}`}>{stateLabel}</span>
      <StreamRates />
      <RecordControls />
      <button className="pause-btn" onClick={togglePause}>
        {paused ? "▶ Resume" : "⏸ Pause"}
      </button>
    </header>
  );
}
