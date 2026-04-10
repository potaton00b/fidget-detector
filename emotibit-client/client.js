#!/usr/bin/env node
// fidget-detector: EmotiBit → local backend bridge.
//
// Adapted from elephantLabs-mobile/bridge/emotibit-bridge.js.
// Key differences:
//   - Points to local Python backend (localhost:8080) instead of remote Spine
//   - No API key required (local dev only)
//   - No capture_start/capture_stop handling (not needed for fidget detection)
//
// Run:     node client.js
// Override: BACKEND_URL=ws://other:8080 SUBNET=192.168.1 node client.js

'use strict';

const dgram  = require('dgram');
const net    = require('net');
const os     = require('os');
const WebSocket = require('ws');

const config   = require('./config');
const protocol = require('./emotibit-protocol');
const { EmotiBitParser } = require('./emotibit-parser');

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

let emotibitIP    = null;
let isActive      = false;
let isStreaming   = false;
let discovered    = false;

let parser        = null;

let dataSocket    = null;   // dgram — listens on UDP 3132
let controlServer = null;   // net.Server — listens on TCP 3133
let controlSocket = null;   // net.Socket — the EmotiBit TCP connection

let heartbeatTimer = null;
let flushTimer     = null;
let scanTimer      = null;
let heartbeatCount = 0;
let lastPingSentMs = 0;

let ws            = null;
let wsConnected   = false;
let wsReconnectAttempt = 0;

// ---------------------------------------------------------------------------
// Timezone offset (integer hours, matching iOS behaviour)
// ---------------------------------------------------------------------------
const timezoneOffsetHours = -Math.round(new Date().getTimezoneOffset() / 60);

// ---------------------------------------------------------------------------
// WebSocket → local backend
// ---------------------------------------------------------------------------

function buildBackendURL() {
  return `${config.backendBaseURL}/ws/ingest/${config.subjectId}`;
}

function connectWebSocket() {
  const url = buildBackendURL();
  console.log(`[WS] Connecting to ${url}`);
  ws = new WebSocket(url);

  ws.on('open', () => {
    wsConnected = true;
    wsReconnectAttempt = 0;
    console.log('[WS] Connected to backend');
    // Handshake: first frame must be { type, timezone_offset_hours }
    ws.send(JSON.stringify({ type: 'handshake', timezone_offset_hours: timezoneOffsetHours }));
  });

  ws.on('message', (data) => {
    // Log any server-side messages for debugging
    try {
      const msg = JSON.parse(data.toString());
      console.log(`[WS] Server message: ${JSON.stringify(msg)}`);
    } catch {
      // ignore non-JSON
    }
  });

  ws.on('close', () => {
    wsConnected = false;
    scheduleWSReconnect();
  });

  ws.on('error', (err) => {
    console.error(`[WS] Error: ${err.message}`);
  });
}

function scheduleWSReconnect() {
  const delayMs = Math.min(
    Math.pow(2, wsReconnectAttempt) * 1000,
    config.reconnectMaxDelayMs
  );
  wsReconnectAttempt += 1;
  console.log(`[WS] Reconnecting in ${delayMs / 1000}s (attempt ${wsReconnectAttempt})`);
  setTimeout(connectWebSocket, delayMs);
}

function sendJSON(obj) {
  if (wsConnected && ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(obj));
  }
}

// ---------------------------------------------------------------------------
// UDP Data Listener (port 3132)
// ---------------------------------------------------------------------------

function startDataListener() {
  if (dataSocket) {
    try { dataSocket.close(); } catch {}
  }
  dataSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });

  dataSocket.on('message', (buf) => {
    const text = buf.toString('utf8');
    const lines = text.split('\n').filter(l => l.trim().length > 0);
    for (const line of lines) {
      const packet = parser.parseLine(line);
      if (packet) parser.accumulate(packet);
    }
    if (!isStreaming) {
      isStreaming = true;
      startFlushTimer();
      console.log('[EmotiBit] Streaming sensor data');
    }
  });

  dataSocket.on('error', (err) => {
    console.error(`[EmotiBit] Data socket error: ${err.message}`);
  });

  dataSocket.bind(config.dataPort, () => {
    console.log(`[EmotiBit] Listening for sensor data on UDP ${config.dataPort}`);
  });
}

// ---------------------------------------------------------------------------
// TCP Control Listener (port 3133)
// ---------------------------------------------------------------------------

function startControlListener() {
  if (controlServer) {
    try { controlServer.close(); } catch {}
  }
  controlServer = net.createServer((socket) => {
    if (!isActive) { socket.destroy(); return; }
    console.log(`[EmotiBit] Connected — control channel established (${socket.remoteAddress})`);
    controlSocket = socket;

    socket.on('error', () => handleDisconnect());
    socket.on('close', () => handleDisconnect());
    socket.resume();

    startHeartbeatTimer();
  });

  controlServer.on('error', (err) => {
    console.error(`[EmotiBit] Control server error: ${err.message}`);
  });

  controlServer.listen(config.controlPort, () => {
    console.log(`[EmotiBit] TCP control listener on port ${config.controlPort}`);
  });
}

// ---------------------------------------------------------------------------
// Heartbeat (1s interval) — EC keepalive + every-5th HE ping for RTT
// ---------------------------------------------------------------------------

function startHeartbeatTimer() {
  if (heartbeatTimer) clearInterval(heartbeatTimer);
  heartbeatCount = 0;
  heartbeatTimer = setInterval(() => {
    if (!isActive || !emotibitIP) return;
    heartbeatCount += 1;

    if (heartbeatCount % config.heartbeatRttEveryN === 0) {
      sendHEPing();
    } else {
      sendUDPPacket(protocol.buildECPacket(), emotibitIP, config.advertisingPort);
    }
  }, config.heartbeatIntervalMs);
}

function sendUDPPacket(message, ip, port) {
  const sock = dgram.createSocket('udp4');
  const buf = Buffer.from(message, 'utf8');
  sock.send(buf, port, ip, (err) => {
    sock.close();
    if (err) console.error(`[EmotiBit] UDP send error: ${err.message}`);
  });
}

function sendHEPing() {
  lastPingSentMs = Date.now();
  const hePkt = protocol.buildHEPacket();
  const buf = Buffer.from(hePkt, 'utf8');

  const sock = dgram.createSocket('udp4');
  sock.send(buf, config.advertisingPort, emotibitIP, (err) => {
    if (err) { sock.close(); return; }
  });

  const timeout = setTimeout(() => {
    try { sock.close(); } catch {}
  }, 500);

  sock.on('message', (msg) => {
    clearTimeout(timeout);
    try { sock.close(); } catch {}

    const response = msg.toString('utf8');
    if (!response.includes(protocol.TAG_HH)) return;

    const receiveMs   = Date.now();
    const roundTripMs = receiveMs - lastPingSentMs;
    const phoneTs     = lastPingSentMs + Math.floor(roundTripMs / 2);

    const parts = response.split(',');
    const deviceTs = parseInt(parts[0], 10);
    if (isNaN(deviceTs)) return;

    const syncPair = {
      type: 'sync_pair',
      timezone_offset_hours: timezoneOffsetHours,
      device_id: config.deviceId,
      phone_ts: phoneTs,
      device_ts: deviceTs,
      round_trip_ms: roundTripMs,
    };

    console.log(`[EmotiBit] Sync: phone=${phoneTs} device=${deviceTs} rtt=${roundTripMs}ms`);
    sendJSON(syncPair);
  });

  sock.on('error', () => {
    clearTimeout(timeout);
    try { sock.close(); } catch {}
  });
}

// ---------------------------------------------------------------------------
// Flush Timer (1s interval)
// ---------------------------------------------------------------------------

function startFlushTimer() {
  if (flushTimer) clearInterval(flushTimer);
  flushTimer = setInterval(() => {
    if (!isActive) return;
    const batches = parser.flush();
    for (const batch of batches) {
      // Log IMU batches with sample count + first sample preview
      const isIMU = batch.sensor_type === 'imu_acc' || batch.sensor_type === 'imu_gyro';
      if (isIMU) {
        const preview = batch.samples[0].map(v => v.toFixed(4)).join(', ');
        console.log(`[${batch.sensor_type.toUpperCase()}] ${batch.samples.length} samples | first: [${preview}]`);
      }
      sendJSON(batch);
    }
  }, config.batchIntervalMs);
}

// ---------------------------------------------------------------------------
// Subnet Discovery
// ---------------------------------------------------------------------------

function getLocalIPAndSubnet() {
  if (config.subnetOverride) {
    const parts = config.subnetOverride.split('.');
    if (parts.length === 3) {
      return { myIP: `${config.subnetOverride}.1`, prefixLength: 24 };
    }
  }

  const VPN_PATTERNS = /nordlynx|nordvpn|openvpn|tun|tap|vpn|wireguard|wg\d/i;
  const interfaces = os.networkInterfaces();
  const entries = Object.entries(interfaces);
  const PREFERRED = /wi-?fi|ethernet|en\d|wlan/i;

  for (const pass of [PREFERRED, /.*/]) {
    for (const [name, addrs] of entries) {
      if (VPN_PATTERNS.test(name)) continue;
      if (!pass.test(name)) continue;
      for (const addr of addrs) {
        if (addr.family !== 'IPv4' || addr.internal) continue;
        if (addr.address.startsWith('169.254.')) continue;
        const prefixLength = cidrFromNetmask(addr.netmask);
        if (prefixLength < 20 && !config.subnetOverride) {
          console.log(`[EmotiBit] Skipping ${name} (${addr.address}/${prefixLength}) — subnet too large, likely VPN`);
          continue;
        }
        return { myIP: addr.address, prefixLength };
      }
    }
  }
  return null;
}

function cidrFromNetmask(netmask) {
  return netmask.split('.').reduce((count, octet) => {
    let n = parseInt(octet, 10);
    let bits = 0;
    while (n) { bits += n & 1; n >>= 1; }
    return count + bits;
  }, 0);
}

function scanableIPs(myIP, prefixLength) {
  const octets = myIP.split('.').map(Number);
  const ipInt = ((octets[0] << 24) | (octets[1] << 16) | (octets[2] << 8) | octets[3]) >>> 0;
  const hostBits = 32 - prefixLength;
  const mask = hostBits === 32 ? 0 : (~((1 << hostBits) - 1)) >>> 0;
  const network = (ipInt & mask) >>> 0;
  const hostCount = (1 << hostBits) - 2;
  if (hostCount <= 0 || hostCount > 1024) return [];

  const ips = [];
  for (let host = 1; host <= hostCount; host++) {
    const addr = (network + host) >>> 0;
    if (addr === ipInt) continue;
    ips.push(`${(addr >>> 24) & 0xFF}.${(addr >>> 16) & 0xFF}.${(addr >>> 8) & 0xFF}.${addr & 0xFF}`);
  }
  return ips;
}

function startSubnetScan() {
  const result = getLocalIPAndSubnet();
  if (!result) {
    console.log('[EmotiBit] No network interface found — retrying in 3s');
    scheduleScanRetry();
    return;
  }
  const { myIP, prefixLength } = result;
  const ips = scanableIPs(myIP, prefixLength);
  console.log(`[EmotiBit] Scanning ${ips.length} IPs on ${myIP}/${prefixLength}`);
  if (config.parallelScan) probeIPsParallel(ips); else probeIPs(ips, 0); // parallelScan flag — revert via config
}

function probeIPs(ips, index) {
  if (!isActive || discovered) return;
  if (index >= ips.length) {
    console.log('[EmotiBit] Scan complete — EmotiBit not found, retrying in 3s');
    scheduleScanRetry();
    return;
  }

  const ip = ips[index];
  const sock = dgram.createSocket('udp4');
  const hePkt = Buffer.from(protocol.buildHEPacket(), 'utf8');
  let responded = false;

  const timeout = setTimeout(() => {
    if (!responded) {
      try { sock.close(); } catch {}
      probeIPs(ips, index + 1);
    }
  }, config.probeTimeoutMs);

  sock.on('message', (msg) => {
    if (responded || discovered) return;
    const response = msg.toString('utf8');
    if (response.includes(protocol.TAG_HH)) {
      responded = true;
      clearTimeout(timeout);
      try { sock.close(); } catch {}

      discovered = true;
      emotibitIP = ip;
      console.log(`[EmotiBit] Discovered at ${ip}`);
      sendECConnect(ip);
    }
  });

  sock.on('error', () => {
    clearTimeout(timeout);
    if (!responded) probeIPs(ips, index + 1);
  });

  sock.bind(() => {
    sock.send(hePkt, config.advertisingPort, ip, (err) => {
      if (err) {
        clearTimeout(timeout);
        try { sock.close(); } catch {}
        probeIPs(ips, index + 1);
      }
    });
  });
}

// Parallel variant of probeIPs — fires all HE probes simultaneously.
// First HH response wins; all others are ignored via the `discovered` flag.
// Falls back to scheduleScanRetry() once every probe has resolved.
function probeIPsParallel(ips) {
  if (!isActive || discovered) return;
  let remaining = ips.length;

  function onDone() {
    remaining -= 1;
    if (remaining === 0 && !discovered) {
      console.log('[EmotiBit] Parallel scan complete — EmotiBit not found, retrying in 3s');
      scheduleScanRetry();
    }
  }

  ips.forEach((ip) => {
    if (!isActive || discovered) { onDone(); return; }

    const sock = dgram.createSocket('udp4');
    const hePkt = Buffer.from(protocol.buildHEPacket(), 'utf8');
    let resolved = false;

    function resolve() {
      if (resolved) return;
      resolved = true;
      onDone();
    }

    const timeout = setTimeout(() => {
      try { sock.close(); } catch {}
      resolve();
    }, config.probeTimeoutMs);

    sock.on('message', (msg) => {
      if (resolved || discovered) return;
      if (msg.toString('utf8').includes(protocol.TAG_HH)) {
        clearTimeout(timeout);
        try { sock.close(); } catch {}
        discovered = true;
        emotibitIP = ip;
        console.log(`[EmotiBit] Discovered at ${ip}`);
        sendECConnect(ip);
        resolve();
      }
    });

    sock.on('error', () => {
      clearTimeout(timeout);
      resolve();
    });

    sock.bind(() => {
      sock.send(hePkt, config.advertisingPort, ip, (err) => {
        if (err) {
          clearTimeout(timeout);
          try { sock.close(); } catch {}
          resolve();
        }
      });
    });
  });
}

function sendECConnect(ip) {
  const ecPkt = protocol.buildECPacket();
  for (let i = 0; i < config.ecRepeatCount; i++) {
    setTimeout(() => {
      if (!isActive) return;
      sendUDPPacket(ecPkt, ip, config.advertisingPort);
    }, i * config.ecRepeatDelayMs);
  }
}

function scheduleScanRetry() {
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    if (!isActive || discovered) return;
    startSubnetScan();
  }, config.scanRetryDelayMs);
}

// ---------------------------------------------------------------------------
// Disconnect + Reconnect
// ---------------------------------------------------------------------------

function handleDisconnect() {
  if (!isActive && !isStreaming) return;
  console.log('[EmotiBit] Disconnected — reconnecting in 3s...');
  tearDown();
  setTimeout(() => { start(); }, config.scanRetryDelayMs);
}

function tearDown() {
  isActive   = false;
  isStreaming = false;
  discovered  = false;
  emotibitIP  = null;

  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  if (flushTimer)     { clearInterval(flushTimer);     flushTimer     = null; }
  if (scanTimer)      { clearTimeout(scanTimer);       scanTimer      = null; }

  if (controlSocket) { try { controlSocket.destroy(); } catch {} controlSocket = null; }
  if (controlServer) { try { controlServer.close();   } catch {} controlServer = null; }
  if (dataSocket)    { try { dataSocket.close();      } catch {} dataSocket    = null; }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

function start() {
  isActive   = true;
  isStreaming = false;
  discovered  = false;
  parser = new EmotiBitParser(config.deviceId, timezoneOffsetHours);

  startControlListener();
  startDataListener();

  setTimeout(() => {
    if (isActive) startSubnetScan();
  }, 500);
}

function shutdown() {
  console.log('\n[Client] Shutting down...');
  tearDown();
  if (ws) { try { ws.close(); } catch {} }
  process.exit(0);
}

process.on('SIGINT',  shutdown);
process.on('SIGTERM', shutdown);

connectWebSocket();
start();

console.log('[Client] fidget-detector EmotiBit client started');
console.log(`[Client] Backend URL: ${buildBackendURL()}`);
console.log(`[Client] Device ID:   ${config.deviceId}`);
console.log(`[Client] Timezone:    ${timezoneOffsetHours}h`);
console.log(`[Client] Expected IMU rate: ${config.expectedImuRateHz} Hz`);
