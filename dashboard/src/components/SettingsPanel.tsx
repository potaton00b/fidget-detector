// SettingsPanel.tsx — auto-rendered classifier tuning sliders.
//
// Schema and current values are fetched from the backend on mount via
// config_get.  Each slider calls config_set on change (debounced 200 ms).
// config_updated broadcasts (from this or other tabs) keep sliders in sync.
//
// Adding a new slider = one line in backend/classifier/config.py.
// No changes needed here.

import { useEffect, useRef, useState } from "react";
import {
  fetchConfig,
  setConfigValue,
  onConfigUpdated,
  type ConfigState,
  type TunableSchema,
} from "../data/settings";

function SliderRow({ tunable, value, onChange }: {
  tunable: TunableSchema;
  value: number;
  onChange: (key: string, value: number) => void;
}) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  function handleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const v = parseFloat(e.target.value);
    onChange(tunable.key, v);

    // Debounce the actual config_set call to avoid flooding the backend
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      setConfigValue(tunable.key, v);
      timerRef.current = null;
    }, 200);
  }

  // Format value: integers for whole-number steps, otherwise 2 decimal places
  const isInt = tunable.step >= 1 && Number.isInteger(tunable.step);
  const displayVal = isInt ? String(Math.round(value)) : value.toFixed(2);

  return (
    <div className="settings-row">
      <label className="settings-label" title={tunable.help}>
        {tunable.label}
      </label>
      <input
        type="range"
        className="settings-slider"
        min={tunable.min}
        max={tunable.max}
        step={tunable.step}
        value={value}
        onChange={handleChange}
      />
      <span className="settings-value">{displayVal}</span>
    </div>
  );
}

function SettingsGroup({ title, tunables, values, onChange }: {
  title: string;
  tunables: TunableSchema[];
  values: Record<string, number>;
  onChange: (key: string, value: number) => void;
}) {
  return (
    <div className="settings-group">
      <div className="settings-group-title">{title}</div>
      {tunables.map((t) => (
        <SliderRow
          key={t.key}
          tunable={t}
          value={values[t.key] ?? t.default}
          onChange={onChange}
        />
      ))}
    </div>
  );
}

export function SettingsPanel() {
  const [config, setConfig] = useState<ConfigState | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchConfig()
      .then(setConfig)
      .catch((e: unknown) => setError(String(e)));
  }, []);

  // Keep in sync with config_updated broadcasts from any tab
  useEffect(() => {
    return onConfigUpdated((key, value) => {
      setConfig((prev) => {
        if (!prev) return prev;
        return { ...prev, values: { ...prev.values, [key]: value } };
      });
    });
  }, []);

  function handleChange(key: string, value: number) {
    setConfig((prev) => {
      if (!prev) return prev;
      return { ...prev, values: { ...prev.values, [key]: value } };
    });
  }

  if (error) {
    return (
      <div className="settings-panel">
        <div className="settings-error">Could not load config: {error}</div>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="settings-panel">
        <div className="settings-loading">Loading settings…</div>
      </div>
    );
  }

  // Group tunables by their group field
  const groups = ["window", "voting", "hysteresis"] as const;
  const groupLabels: Record<string, string> = {
    window: "Window",
    voting: "Voting",
    hysteresis: "Hysteresis",
  };

  return (
    <div className="settings-panel">
      <div className="settings-title">Classifier settings</div>
      {groups.map((g) => {
        const tunables = config.schema.filter((t) => t.group === g);
        if (tunables.length === 0) return null;
        return (
          <SettingsGroup
            key={g}
            title={groupLabels[g]}
            tunables={tunables}
            values={config.values}
            onChange={handleChange}
          />
        );
      })}
      <div className="settings-hint">
        Changes take effect within one window (~window_s seconds).
        Defaults restore automatically if config.json is missing or corrupt.
      </div>
    </div>
  );
}
