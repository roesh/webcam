// recordService.js - Native screenshot, video recording, and 30s replay buffer
import { bus } from '../core/eventBus.js';
import { trimWebm } from './webmTrimmer.js';

let activeStream = null;
let downloadHandler = null;
let mediaRecorder = null;
let recordChunks = [];
let recordTimer = null;
let recordDuration = 0;
let replayRecorder = null;
let replayBuffer = null; // { init, chunks } owned by the current replayRecorder

let replayArmed = false;

export const setDownloadHandler = fn => { downloadHandler = fn; };

function getBestMimeType(preferWebm = false) {
  const types = preferWebm
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return types.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
}

// Browsers default to ~2.5 Mbps regardless of resolution, which starves 1080p60 motion (blur, dropped frames).
// 0.065 bits per pixel (1080p60 ≈ 8 Mbps) is the measured knee: higher rates mostly just grow the file.
function getRecorderOptions(mimeType) {
  const { width = 1920, height = 1080, frameRate = 60 } = activeStream.getVideoTracks()[0]?.getSettings() ?? {};
  const videoBitsPerSecond = Math.round(Math.max(4e6, width * height * frameRate * 0.065));
  return { ...(mimeType && { mimeType }), videoBitsPerSecond };
}

function getTimestamp() {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function takeSnapshot() {
  const track = activeStream?.getVideoTracks()[0];
  if (!track) {
    bus.emit('evt:status', { busy: false, text: 'No active stream for snapshot.', isError: true });
    return;
  }
  try {
    bus.emit('evt:status', { busy: true, text: 'Capturing snapshot…' });
    const bitmap = await new ImageCapture(track).grabFrame();
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    canvas.getContext('2d').drawImage(bitmap, 0, 0);
    const blob = await canvas.convertToBlob({ type: 'image/png' });
    bitmap.close();
    const filename = `snapshot_${getTimestamp()}.png`;
    downloadHandler?.(blob, filename);
    bus.emit('evt:status', { busy: false, text: `Snapshot saved: ${filename}` });
  } catch (err) {
    bus.emit('evt:status', { busy: false, text: 'Snapshot capture failed.', isError: true });
  }
}

function toggleRecord() {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
    return;
  }
  if (!activeStream) {
    bus.emit('evt:status', { busy: false, text: 'No active stream to record.', isError: true });
    return;
  }
  const mimeType = getBestMimeType();
  recordChunks = [];
  recordDuration = 0;
  try {
    mediaRecorder = new MediaRecorder(activeStream, getRecorderOptions(mimeType));
    mediaRecorder.ondataavailable = e => { if (e.data?.size > 0) recordChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      clearInterval(recordTimer);
      recordTimer = null;
      bus.emit('evt:record-state', { recording: false, durationSec: 0 });
      const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(recordChunks, { type: mimeType || 'video/webm' });
      recordChunks = [];
      const filename = `record_${getTimestamp()}.${ext}`;
      downloadHandler?.(blob, filename);
      bus.emit('evt:status', { busy: false, text: `Recording saved: ${filename}` });
    };
    mediaRecorder.start(1000);
    recordTimer = setInterval(() => {
      recordDuration++;
      bus.emit('evt:record-state', { recording: true, durationSec: recordDuration });
    }, 1000);
    bus.emit('evt:record-state', { recording: true, durationSec: 0 });
    bus.emit('evt:status', { busy: false, text: 'Recording started…' });
  } catch (err) {
    bus.emit('evt:status', { busy: false, text: 'Failed to start recording.', isError: true });
  }
}

function startReplayBuffer() {
  stopReplayBuffer();
  if (!activeStream) return;
  const mimeType = getBestMimeType(true);
  try {
    replayRecorder = new MediaRecorder(activeStream, getRecorderOptions(mimeType));
    const buffer = replayBuffer = { init: null, chunks: [] };
    replayRecorder.ondataavailable = e => {
      if (!e.data || e.data.size === 0) return;
      buffer.init ??= e.data;
      const now = Date.now();
      buffer.chunks.push({ time: now, data: e.data });
      const cutoff = now - 36000; // Extra 6s so a keyframe exists before the 30s mark
      while (buffer.chunks[0].time < cutoff) buffer.chunks.shift();
    };
    replayRecorder.start(1000);
  } catch (err) {}
}

function stopReplayBuffer() {
  if (replayRecorder && replayRecorder.state !== 'inactive') {
    try { replayRecorder.stop(); } catch (e) {}
  }
  replayRecorder = null;
  replayBuffer = null;
}

function toggleReplayBuffer() {
  replayArmed = !replayArmed;
  if (replayArmed) {
    if (activeStream) startReplayBuffer();
    bus.emit('evt:status', { busy: false, text: '30s Buffer armed (buffering rolling clip)' });
  } else {
    stopReplayBuffer();
    bus.emit('evt:status', { busy: false, text: '30s Buffer off (low CPU mode)' });
  }
  bus.emit('evt:replay-buffer-state', { armed: replayArmed });
}

async function saveReplay() {
  if (!replayArmed) {
    bus.emit('evt:status', { busy: false, text: 'Buffer is OFF. Click "Buffer" to arm 30s cache.', isError: true });
    return;
  }
  const buffer = replayBuffer; // Stays valid even if the stream stops mid-save
  if (replayRecorder?.state === 'recording') {
    // requestData() delivers asynchronously; wait so the clip runs up to the moment of the key press
    const flushed = new Promise(resolve => replayRecorder.addEventListener('dataavailable', resolve, { once: true }));
    replayRecorder.requestData();
    await flushed;
  }
  if (!buffer?.chunks.length) {
    bus.emit('evt:status', { busy: false, text: 'No replay buffer recorded yet.', isError: true });
    return;
  }
  const mimeType = getBestMimeType(true);
  const init = buffer.init, chunks = buffer.chunks.map(c => c.data);
  const [initBytes, bufferBytes] = await Promise.all([init, new Blob(chunks)].map(async b => new Uint8Array(await b.arrayBuffer())));
  const parts = trimWebm(initBytes, bufferBytes, 30000) || (chunks[0] === init ? chunks : [init, ...chunks]);
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  const blob = new Blob(parts, { type: mimeType || 'video/webm' });
  const filename = `replay_30s_${getTimestamp()}.${ext}`;
  downloadHandler?.(blob, filename);
  bus.emit('evt:status', { busy: false, text: `30s Replay saved: ${filename}` });
}

function onStopAll() {
  if (mediaRecorder && mediaRecorder.state === 'recording') mediaRecorder.stop();
  stopReplayBuffer();
  activeStream = null;
}

bus.on('cmd:take-snapshot', takeSnapshot);
bus.on('cmd:toggle-record', toggleRecord);
bus.on('cmd:toggle-replay-buffer', toggleReplayBuffer);
bus.on('cmd:save-replay', saveReplay);
bus.on('evt:stream-started', ({ stream }) => {
  activeStream = stream;
  if (replayArmed) startReplayBuffer();
});
bus.on('evt:stream-stopped', onStopAll);
bus.on('cmd:stop-stream', onStopAll);
