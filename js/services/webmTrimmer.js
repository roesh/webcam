// webmTrimmer.js - Cut a rolling WebM buffer into a clean clip without re-encoding
const ID = { SEGMENT: 0x18538067, INFO: 0x1549a966, DURATION: 0x4489, TRACKS: 0x1654ae6b, TRACK: 0xae, TRACK_NUMBER: 0xd7, TRACK_TYPE: 0x83,
  CLUSTER: 0x1f43b675, TIMECODE: 0xe7, SIMPLE_BLOCK: 0xa3 };
const CONTAINERS = new Set([ID.SEGMENT, ID.TRACKS, ID.TRACK, ID.CLUSTER]);

function readVint(bytes, pos, keepMarker) {
  const length = Math.clz32(bytes[pos]) - 23;
  if (length > 8 || pos + length > bytes.length) return null;
  let value = keepMarker ? bytes[pos] : bytes[pos] & (0xff >> length);
  for (let i = 1; i < length; i++) value = value * 256 + bytes[pos + i];
  return { length, value };
}

const readUint = (bytes, start, end) => bytes.subarray(start, end).reduce((v, b) => v * 256 + b, 0);

// Walks elements in order, descending into containers; stops at the first incomplete element.
function* walk(bytes, pos) {
  while (pos < bytes.length) {
    const id = readVint(bytes, pos, true);
    const size = id && readVint(bytes, pos + id.length, false);
    if (!size) return;
    const data = pos + id.length + size.length;
    const isContainer = CONTAINERS.has(id.value);
    const end = isContainer ? data : data + size.value;
    if (end > bytes.length) return;
    yield { id: id.value, pos, data, end };
    pos = end;
  }
}

function readHeader(bytes) {
  let trackNumber = null, videoTrack = null, info = null;
  for (const el of walk(bytes, 0)) {
    if (el.id === ID.INFO) info = el;
    else if (el.id === ID.TRACK_NUMBER) trackNumber = readUint(bytes, el.data, el.end);
    else if (el.id === ID.TRACK_TYPE && bytes[el.data] === 1) videoTrack = trackNumber;
    else if (el.id === ID.CLUSTER) return videoTrack === null ? null : { header: bytes.subarray(0, el.pos), info, videoTrack };
  }
  return null;
}

// Recorders leave the duration out, so players show no length; rebuild the Info element with it included.
function withDuration(header, info, durationMs) {
  if (!info) return [header];
  const kept = [];
  for (const el of walk(header.subarray(0, info.end), info.data)) {
    if (el.id !== ID.DURATION) kept.push(header.subarray(el.pos, el.end));
  }
  const duration = new DataView(new ArrayBuffer(11));
  duration.setUint16(0, ID.DURATION);
  duration.setUint8(2, 0x88);
  duration.setFloat64(3, durationMs);
  const head = new DataView(new ArrayBuffer(8));
  head.setUint32(0, ID.INFO);
  head.setUint32(4, 0x10000000 + kept.reduce((n, part) => n + part.length, duration.byteLength));
  return [header.subarray(0, info.pos), head.buffer, ...kept, duration.buffer, header.subarray(info.end)];
}

// The buffer may begin mid-frame, so locate the first Cluster by its ID followed by a Timecode element.
function findFirstCluster(bytes) {
  for (let i = bytes.indexOf(0x1f); i !== -1; i = bytes.indexOf(0x1f, i + 1)) {
    if (bytes[i + 1] !== 0x43 || bytes[i + 2] !== 0xb6 || bytes[i + 3] !== 0x75) continue;
    const size = readVint(bytes, i + 4, false);
    if (size && bytes[i + 4 + size.length] === ID.TIMECODE) return i;
  }
  return -1;
}

function readClusters(bytes, videoTrack) {
  const clusters = [];
  let end = 0, lastTime = 0;
  const first = findFirstCluster(bytes);
  if (first === -1) return { clusters, end, lastTime };
  for (const el of walk(bytes, first)) {
    const current = clusters[clusters.length - 1];
    if (el.id === ID.CLUSTER) {
      clusters.push({ pos: el.pos, time: 0, timecode: null, startsOnKeyframe: null });
    } else if (el.id === ID.TIMECODE) {
      current.time = readUint(bytes, el.data, el.end);
      current.timecode = el;
    } else if (el.id === ID.SIMPLE_BLOCK) {
      const track = readVint(bytes, el.data, false);
      const flags = el.data + track.length + 2;
      // Block layout: track number, 2-byte relative time, then flags (0x80 = keyframe)
      lastTime = Math.max(lastTime, current.time + readUint(bytes, flags - 2, flags));
      if (track.value === videoTrack) current.startsOnKeyframe ??= Boolean(bytes[flags] & 0x80);
    }
    end = el.end;
  }
  return { clusters, end, lastTime };
}

/**
 * Returns Blob parts for a clip that starts on a keyframe at time 0 and covers at least the last
 * `durationMs` when the buffer is long enough, or null if the data cannot be trimmed.
 */
export function trimWebm(initBytes, bufferBytes, durationMs) {
  const source = readHeader(initBytes);
  if (!source) return null;
  const { clusters, end, lastTime } = readClusters(bufferBytes, source.videoTrack);
  const keyframes = clusters.filter(c => c.startsOnKeyframe);
  if (keyframes.length === 0) return null;

  const cutoff = clusters[clusters.length - 1].time - durationMs;
  const start = keyframes.filter(c => c.time <= cutoff).pop() || keyframes[0];
  for (const { pos, time, timecode } of clusters) {
    if (pos < start.pos || !timecode) continue;
    let value = time - start.time;
    for (let i = timecode.end - 1; i >= timecode.data; i--) {
      bufferBytes[i] = value % 256;
      value = Math.floor(value / 256);
    }
  }
  return [...withDuration(source.header, source.info, lastTime - start.time), bufferBytes.subarray(start.pos, end)];
}
