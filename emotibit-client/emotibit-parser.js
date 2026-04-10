// EmotiBit CSV packet parser and sensor data accumulator.
// Copied verbatim from elephantLabs-mobile/bridge/emotibit-parser.js

const { AXIS_GROUPS, TAG_TO_AXIS, SINGLE_CHANNEL_TAGS } = require('./emotibit-protocol');

class EmotiBitParser {
  /**
   * @param {string} deviceId - Device ID included in every SensorBatch
   * @param {number} timezoneOffsetHours - Integer timezone offset for messages
   */
  constructor(deviceId, timezoneOffsetHours) {
    this.deviceId = deviceId;
    this.timezoneOffsetHours = timezoneOffsetHours;

    // sensorType → { timestamps: number[], values: number[][] }
    this._singleChannelBuffers = {};

    // groupKey → Array<{ timestamp: number, partial: (number|null)[] }>
    this._axisBuffers = {};
  }

  // ---------------------------------------------------------------------------
  // Parse
  // ---------------------------------------------------------------------------

  /**
   * Parse a single CSV line into a packet object.
   * Format: <timestamp>,<packetNumber>,<dataLength>,<typeTag>,<version>,<reliability>[,values...]\n
   *
   * Returns null if the line is malformed or has fewer than 7 fields.
   */
  parseLine(line) {
    const trimmed = line.trimEnd();
    const parts = trimmed.split(',');

    if (parts.length < 7) return null;

    const timestamp       = parseInt(parts[0], 10);
    const packetNumber    = parseInt(parts[1], 10);
    const dataLength      = parseInt(parts[2], 10);
    const typeTag         = parts[3];
    const protocolVersion = parseInt(parts[4], 10);
    const reliability     = parseInt(parts[5], 10);

    if (
      isNaN(timestamp) || isNaN(packetNumber) || isNaN(dataLength) ||
      isNaN(protocolVersion) || isNaN(reliability)
    ) {
      return null;
    }

    const values = [];
    for (let i = 6; i < parts.length; i++) {
      const v = parseFloat(parts[i]);
      if (!isNaN(v)) values.push(v);
    }

    return { timestamp, packetNumber, dataLength, typeTag, protocolVersion, reliability, values };
  }

  // ---------------------------------------------------------------------------
  // Accumulate
  // ---------------------------------------------------------------------------

  accumulate(packet) {
    const axisInfo = TAG_TO_AXIS[packet.typeTag];
    if (axisInfo) {
      this._accumulateAxis(axisInfo.groupKey, axisInfo.axisIndex, packet);
      return true;
    }

    const sensorType = SINGLE_CHANNEL_TAGS[packet.typeTag];
    if (sensorType) {
      this._accumulateSingleChannel(sensorType, packet);
      return true;
    }

    return false;
  }

  _accumulateSingleChannel(sensorType, packet) {
    if (!this._singleChannelBuffers[sensorType]) {
      this._singleChannelBuffers[sensorType] = { timestamps: [], values: [] };
    }
    const buf = this._singleChannelBuffers[sensorType];
    for (const value of packet.values) {
      buf.timestamps.push(packet.timestamp);
      buf.values.push([value]);
    }
  }

  _accumulateAxis(groupKey, axisIndex, packet) {
    const axisCount = AXIS_GROUPS[groupKey].axisOrder.length;

    if (!this._axisBuffers[groupKey]) {
      this._axisBuffers[groupKey] = [];
    }
    const entries = this._axisBuffers[groupKey];

    for (const value of packet.values) {
      let found = false;
      for (let i = entries.length - 1; i >= 0; i--) {
        if (entries[i].partial[axisIndex] === null) {
          entries[i].partial[axisIndex] = value;
          found = true;
          break;
        }
      }
      if (!found) {
        const partial = new Array(axisCount).fill(null);
        partial[axisIndex] = value;
        entries.push({ timestamp: packet.timestamp, partial });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Flush
  // ---------------------------------------------------------------------------

  /**
   * Flush all accumulated samples as SensorBatch objects. Clears all buffers.
   * Multi-axis samples are only emitted when all axes are present.
   */
  flush() {
    const batches = [];

    for (const [sensorType, buf] of Object.entries(this._singleChannelBuffers)) {
      if (buf.timestamps.length > 0) {
        batches.push({
          type: 'sensor_batch',
          timezone_offset_hours: this.timezoneOffsetHours,
          device_id: this.deviceId,
          sensor_type: sensorType,
          timestamps_ms: buf.timestamps,
          samples: buf.values,
        });
      }
    }
    this._singleChannelBuffers = {};

    for (const [groupKey, entries] of Object.entries(this._axisBuffers)) {
      if (entries.length === 0) continue;
      const sensorType = AXIS_GROUPS[groupKey].spineSensorType;
      const timestamps = [];
      const samples = [];

      for (const entry of entries) {
        const complete = entry.partial.filter(v => v !== null);
        if (complete.length === entry.partial.length) {
          timestamps.push(entry.timestamp);
          samples.push(complete);
        }
      }

      if (timestamps.length > 0) {
        batches.push({
          type: 'sensor_batch',
          timezone_offset_hours: this.timezoneOffsetHours,
          device_id: this.deviceId,
          sensor_type: sensorType,
          timestamps_ms: timestamps,
          samples,
        });
      }
    }
    this._axisBuffers = {};

    return batches;
  }
}

module.exports = { EmotiBitParser };
