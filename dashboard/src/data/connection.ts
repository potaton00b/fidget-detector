// connection.ts — WebSocket client that feeds the data store.
//
// Connects to /ws/dashboard on the backend, parses each SensorBatch,
// and forwards it to dataStore.onBatch().  Reconnects automatically.

import { onBatch } from "./dataStore";
import type { SensorBatch } from "../types";

const DASHBOARD_URL = "ws://localhost:8080/ws/dashboard";
const MAX_RECONNECT_DELAY_MS = 5_000;

export type ConnectionState = "connecting" | "connected" | "disconnected";

type StateListener = (state: ConnectionState) => void;

let _state: ConnectionState = "disconnected";
const _stateListeners = new Set<StateListener>();
let _ws: WebSocket | null = null;
let _reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let _reconnectDelay = 500;

function _setState(next: ConnectionState): void {
  if (_state === next) return;
  _state = next;
  _stateListeners.forEach((fn) => fn(next));
}

function _connect(): void {
  if (_ws) return;
  _setState("connecting");

  const ws = new WebSocket(DASHBOARD_URL);
  _ws = ws;

  ws.onopen = () => {
    _reconnectDelay = 500;
    _setState("connected");
  };

  ws.onmessage = (evt) => {
    let data: unknown;
    try {
      data = JSON.parse(evt.data as string);
    } catch {
      return;
    }
    if (
      data !== null &&
      typeof data === "object" &&
      (data as { type?: string }).type === "sensor_batch"
    ) {
      onBatch(data as SensorBatch);
    }
  };

  ws.onclose = () => {
    _ws = null;
    _setState("disconnected");
    _scheduleReconnect();
  };

  ws.onerror = () => {
    ws.close();
  };
}

function _scheduleReconnect(): void {
  if (_reconnectTimer !== null) return;
  _reconnectTimer = setTimeout(() => {
    _reconnectTimer = null;
    _reconnectDelay = Math.min(_reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
    _connect();
  }, _reconnectDelay);
}

/** Start the connection (called once from main.tsx) */
export function startConnection(): void {
  _connect();
}

/** Subscribe to connection state changes */
export function onStateChange(fn: StateListener): () => void {
  _stateListeners.add(fn);
  return () => _stateListeners.delete(fn);
}

/** Current connection state */
export function getConnectionState(): ConnectionState {
  return _state;
}
