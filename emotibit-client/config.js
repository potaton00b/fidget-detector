// fidget-detector: EmotiBit client configuration.
//
// By default points to the local Python backend on port 8080.
// Override with environment variables:
//   BACKEND_URL=ws://192.168.1.100:8080 node client.js
//   DEVICE_ID=emotibit-lab SUBNET=192.168.1 node client.js

module.exports = {
  // --- Local backend (Python FastAPI server in ../backend/) ---
  // No API key required in local dev mode.
  backendBaseURL: process.env.BACKEND_URL   || 'ws://localhost:8080',
  subjectId:      process.env.SUBJECT_ID    || 'fidget-dev',

  // --- Device identity ---
  deviceId: process.env.DEVICE_ID || 'emotibit',

  // --- EmotiBit network ports (fixed by the EmotiBit hardware protocol) ---
  advertisingPort: 3131,  // UDP: host sends HE probes, EmotiBit responds HH
  dataPort:        3132,  // UDP: EmotiBit streams sensor CSV packets to host
  controlPort:     3133,  // TCP: EmotiBit connects TO the host for keepalive

  // --- Expected IMU sample rate ---
  // EmotiBit IMU (BMI160) outputs at ~60 Hz by default. This rate is fixed in
  // the EmotiBit firmware and cannot be changed at runtime — it would require
  // recompiling the firmware with different divisor constants.
  // 60 Hz is sufficient for fidget detection: fidget content peaks at ~10 Hz,
  // so 60 Hz gives 3x Nyquist headroom.
  // At 60 Hz, each 1s flush will contain ~60 imu_acc and ~60 imu_gyro samples.
  expectedImuRateHz: 60,

  // --- Timing ---
  batchIntervalMs:     1000,  // Flush sensor buffers every 1 second
  heartbeatIntervalMs: 1000,  // Send EC keepalive every 1 second
  heartbeatRttEveryN:  5,     // Every 5th heartbeat: send HE ping for RTT measurement
  ecRepeatCount:       10,    // Send EC connect packet this many times on discovery
  ecRepeatDelayMs:     100,   // Delay between repeated EC packets (ms)
  scanRetryDelayMs:    3000,  // Retry subnet scan after this delay if not found
  probeTimeoutMs:      2000,  // Timeout per IP during subnet scan (increased from 100 for parallel scan — revert if needed)

  // --- Subnet override (optional) ---
  // Set SUBNET to a prefix like '192.168.1' to skip auto-detection.
  subnetOverride: process.env.SUBNET || null,

  // --- WebSocket reconnect ---
  reconnectMaxDelayMs: 30000,

  // --- Parallel subnet scan ---
  // true  = probe all IPs simultaneously (fast, ~1 RTT to discover)
  // false = probe IPs one at a time (original serial behaviour, slow but proven)
  // To revert: set this to false and restart the client.
  parallelScan: true,
};
