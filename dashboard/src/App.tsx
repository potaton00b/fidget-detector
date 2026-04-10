// App.tsx — top-level layout.
//
// Phase 3: wraps everything in a tab switcher.
// Live tab  → ConnectionStatus (with Record button) + panel grid
// Replay tab → ReplayControls + panel grid
//
// The panel grid is shared — it renders LAYOUT and reads from the data store,
// which is fed by whichever source is currently active (live or replay).

import { useSyncExternalStore } from "react";
import { LAYOUT } from "./config/layout";
import { ConnectionStatus } from "./components/ConnectionStatus";
import { PanelFrame } from "./components/PanelFrame";
import { SettingsPanel } from "./components/SettingsPanel";
import { TimeSeriesPanel } from "./components/TimeSeriesPanel";
import { Tabs } from "./components/Tabs";
import { ReplayControls } from "./components/ReplayControls";
import { getTab, subscribe as subscribeMode } from "./state/appMode";
import type { PanelConfig } from "./types";

function renderPanel(panel: PanelConfig) {
  switch (panel.component) {
    case "TimeSeries":
      return <TimeSeriesPanel streamIds={panel.streamIds} />;
    default:
      return <div>Unknown component: {panel.component}</div>;
  }
}

function PanelGrid() {
  return (
    <main className="panel-grid">
      {LAYOUT.map((panel) => (
        <PanelFrame key={panel.id} panel={panel}>
          {renderPanel(panel)}
        </PanelFrame>
      ))}
    </main>
  );
}

export function App() {
  const tab = useSyncExternalStore(subscribeMode, getTab);

  return (
    <div className="app">
      <Tabs />
      {tab === "live" ? (
        <>
          <ConnectionStatus />
          <PanelGrid />
        </>
      ) : tab === "replay" ? (
        <>
          <ReplayControls />
          <PanelGrid />
        </>
      ) : (
        <SettingsPanel />
      )}
    </div>
  );
}
