// control.ts — WebSocket client for the /ws/control command channel.
//
// Separate from the data WebSocket so recording/replay commands never
// contend with the IMU sample stream.
//
// Usage:
//   sendControl({ type: "recorder_start" })
//   sendControlAndWait({ type: "recordings_list" }, "recordings_list").then(...)
//   onControlMessage((msg) => { if (msg.type === "replay_status") { ... } })

import { resetBuffers } from "./dataStore";

const CONTROL_URL = "ws://localhost:8080/ws/control";
const MAX_RECONNECT_DELAY_MS = 5_000;

export type ControlMessage = Record<string, unknown>;
type MessageHandler = (msg: ControlMessage) => void;

let _ws: WebSocket | null = null;
let _reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let _reconnectDelay = 500;

const _handlers = new Set<MessageHandler>();
const _pendingQueue: string[] = []; // messages sent before WS is open

// pending one-shot promises keyed by reply type
const _pending = new Map<string, (msg: ControlMessage) => void>();

function _connect(): void {
  if (_ws) return;

  const ws = new WebSocket(CONTROL_URL);
  _ws = ws;

  ws.onopen = () => {
    _reconnectDelay = 500;
    // Flush any commands that arrived before connection was established
    while (_pendingQueue.length > 0) {
      ws.send(_pendingQueue.shift()!);
    }
  };

  ws.onmessage = (evt) => {
    let msg: ControlMessage;
    try {
      msg = JSON.parse(evt.data as string) as ControlMessage;
    } catch {
      return;
    }

    const type = msg.type as string;

    // Handle source_reset: clear dashboard ring buffers
    if (type === "source_reset") {
      resetBuffers();
    }

    // Resolve a waiting sendControlAndWait promise
    if (_pending.has(type)) {
      _pending.get(type)!(msg);
      _pending.delete(type);
    }

    // Notify all persistent subscribers
    _handlers.forEach((fn) => fn(msg));
  };

  ws.onclose = () => {
    _ws = null;
    if (_reconnectTimer !== null) return;
    _reconnectTimer = setTimeout(() => {
      _reconnectTimer = null;
      _reconnectDelay = Math.min(_reconnectDelay * 2, MAX_RECONNECT_DELAY_MS);
      _connect();
    }, _reconnectDelay);
  };

  ws.onerror = () => ws.close();
}

// Start connecting immediately when the module is imported
_connect();

/** Send a fire-and-forget command. Safe to call before connection is open. */
export function sendControl(msg: ControlMessage): void {
  const text = JSON.stringify(msg);
  if (_ws && _ws.readyState === WebSocket.OPEN) {
    _ws.send(text);
  } else {
    _pendingQueue.push(text);
  }
}

/**
 * Send a command and wait for a response with the given type.
 * Resolves with the full response message.
 */
export function sendControlAndWait(
  msg: ControlMessage,
  replyType: string,
): Promise<ControlMessage> {
  return new Promise((resolve) => {
    _pending.set(replyType, resolve);
    sendControl(msg);
  });
}

/** Subscribe to all incoming control messages. Returns an unsubscribe fn. */
export function onControlMessage(handler: MessageHandler): () => void {
  _handlers.add(handler);
  return () => _handlers.delete(handler);
}
