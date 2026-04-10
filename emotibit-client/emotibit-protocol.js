// EmotiBit protocol constants and packet builders.
// Copied verbatim from elephantLabs-mobile/bridge/emotibit-protocol.js

// --- Type tags ---
const TAG_HE = 'HE'; // Hello EmotiBit — discovery probe sent by host
const TAG_HH = 'HH'; // Hello Host — discovery response from EmotiBit
const TAG_EC = 'EC'; // EmotiBit Connect — tells EmotiBit which ports to use

// --- Ports (must match config.js) ---
const CONTROL_PORT = 3133;
const DATA_PORT    = 3132;

// --- Packet counter (incremented on every buildPacket call) ---
let packetCounter = 0;

/**
 * Build a CSV packet in EmotiBit wire format:
 *   0,<counter>,<dataLen>,<typeTag>,1,100[,payload...]\n
 *
 * @param {string} typeTag - 2-character type identifier
 * @param {string[]} payload - optional payload values
 * @returns {string} UTF-8 CSV packet string (includes trailing \n)
 */
function buildPacket(typeTag, payload = []) {
  packetCounter += 1;
  const dataLen = payload.length;
  const parts = ['0', String(packetCounter), String(dataLen), typeTag, '1', '100', ...payload];
  return parts.join(',') + '\n';
}

/** HE discovery probe: `0,<pkt#>,0,HE,1,100\n` */
function buildHEPacket() {
  return buildPacket(TAG_HE);
}

/** EC connect command: `0,<pkt#>,4,EC,1,100,CP,3133,DP,3132\n` */
function buildECPacket() {
  return buildPacket(TAG_EC, ['CP', String(CONTROL_PORT), 'DP', String(DATA_PORT)]);
}

// --- Multi-axis sensor groups ---
// Each group waits for all axis tags to arrive before emitting a complete [x, y, z] sample.
const AXIS_GROUPS = {
  imu_acc:  { spineSensorType: 'imu_acc',  axisOrder: ['AX', 'AY', 'AZ'] },
  imu_gyro: { spineSensorType: 'imu_gyro', axisOrder: ['GX', 'GY', 'GZ'] },
  imu_mag:  { spineSensorType: 'imu_mag',  axisOrder: ['MX', 'MY', 'MZ'] },
};

// --- Reverse lookup: TypeTag → { groupKey, axisIndex } ---
const TAG_TO_AXIS = {};
for (const [groupKey, group] of Object.entries(AXIS_GROUPS)) {
  group.axisOrder.forEach((tag, index) => {
    TAG_TO_AXIS[tag] = { groupKey, axisIndex: index };
  });
}

// --- Single-channel sensor tag → Spine sensorType ---
const SINGLE_CHANNEL_TAGS = {
  PI: 'ppg',
  PR: 'ppg_red',
  PG: 'ppg_green',
  EA: 'eda',
  EL: 'eda_level',
  T1: 'temp',
  TH: 'temp_thermopile',
};

module.exports = {
  TAG_HE,
  TAG_HH,
  TAG_EC,
  buildPacket,
  buildHEPacket,
  buildECPacket,
  AXIS_GROUPS,
  TAG_TO_AXIS,
  SINGLE_CHANNEL_TAGS,
};
