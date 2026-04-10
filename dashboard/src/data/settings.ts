// settings.ts — thin wrapper over control.ts for classifier config get/set.
//
// fetchConfig()            → asks backend for schema + current values
// setConfigValue(key, val) → sends config_set, backend persists to config.json
// onConfigUpdated(fn)      → called whenever any value changes (own slider or
//                            another tab's config_updated broadcast)

import { sendControlAndWait, sendControl, onControlMessage } from "./control";

export interface TunableSchema {
  key: string;
  label: string;
  default: number;
  min: number;
  max: number;
  step: number;
  group: string;
  help: string;
}

export interface ConfigState {
  schema: TunableSchema[];
  values: Record<string, number>;
}

type UpdateHandler = (key: string, value: number) => void;
const _updateHandlers = new Set<UpdateHandler>();

// Forward config_updated broadcasts to registered handlers
onControlMessage((msg) => {
  if (msg.type === "config_updated") {
    const key = msg.key as string;
    const value = Number(msg.value);
    _updateHandlers.forEach((fn) => fn(key, value));
  }
});

/** Fetch the full schema and current values from the backend. */
export async function fetchConfig(): Promise<ConfigState> {
  const reply = await sendControlAndWait({ type: "config_get" }, "config");
  return {
    schema: reply.schema as TunableSchema[],
    values: reply.values as Record<string, number>,
  };
}

/** Send a single slider value change to the backend. */
export function setConfigValue(key: string, value: number): void {
  sendControl({ type: "config_set", key, value });
}

/** Subscribe to config_updated messages (from any tab).  Returns unsubscribe fn. */
export function onConfigUpdated(fn: UpdateHandler): () => void {
  _updateHandlers.add(fn);
  return () => _updateHandlers.delete(fn);
}
