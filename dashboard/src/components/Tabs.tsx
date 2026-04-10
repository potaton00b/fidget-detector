// Tabs.tsx — top-level tab bar: "Live" / "Replay" / "Settings".
// Clicking Live or Replay sends mode_set to the backend and clears buffers.
// Clicking Settings is front-end-only; the backend mode stays unchanged.

import { useSyncExternalStore } from "react";
import { getTab, setTab, subscribe } from "../state/appMode";

export function Tabs() {
  const tab = useSyncExternalStore(subscribe, getTab);

  return (
    <nav className="tabs">
      <button
        className={`tab-btn${tab === "live" ? " tab-btn--active" : ""}`}
        onClick={() => setTab("live")}
      >
        Live
      </button>
      <button
        className={`tab-btn${tab === "replay" ? " tab-btn--active" : ""}`}
        onClick={() => setTab("replay")}
      >
        Replay
      </button>
      <button
        className={`tab-btn${tab === "settings" ? " tab-btn--active" : ""}`}
        onClick={() => setTab("settings")}
      >
        Settings
      </button>
    </nav>
  );
}
