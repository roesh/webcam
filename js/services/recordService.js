// recordService.js - Native screenshot, video recording, and 30s replay buffer
import { bus } from '../core/eventBus.js';

let activeStream = null;
let downloadHandler = null;
let mediaRecorder = null;
let recordChunks = [];
let recordTimer = null;
let recordDuration = 0;
let replayRecorder = null;
let replayChunks = [];
let replayInitChunk = null;

let replayArmed = false;

export const setDownloadHandler = fn => { downloadHandler = fn; };

function getBestMimeType(preferWebm = false) {
  const types = preferWebm
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return types.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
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
    mediaRecorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined);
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
    replayRecorder = new MediaRecorder(activeStream, mimeType ? { mimeType } : undefined);
    replayInitChunk = null;
    replayChunks = [];
    replayRecorder.ondataavailable = e => {
      if (!e.data || e.data.size === 0) return;
      if (!replayInitChunk) replayInitChunk = e.data;
      const now = Date.now();
      replayChunks.push({ time: now, data: e.data });
      const cutoff = now - 30000;
      while (replayChunks.length > 0 && replayChunks[0].time < cutoff) replayChunks.shift();
    };
    replayRecorder.start(1000);
  } catch (err) {}
}

function stopReplayBuffer() {
  if (replayRecorder && replayRecorder.state !== 'inactive') {
    try { replayRecorder.stop(); } catch (e) {}
  }
  replayRecorder = null;
  replayChunks = [];
  replayInitChunk = null;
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

function saveReplay() {
  if (!replayArmed) {
    bus.emit('evt:status', { busy: false, text: 'Buffer is OFF. Click "Buffer" to arm 30s cache.', isError: true });
    return;
  }
  if (replayRecorder && replayRecorder.state === 'recording') {
    try { replayRecorder.requestData(); } catch (e) {}
  }
  if (replayChunks.length === 0) {
    bus.emit('evt:status', { busy: false, text: 'No replay buffer recorded yet.', isError: true });
    return;
  }
  const mimeType = getBestMimeType(true);
  const chunksToSave = replayChunks.map(c => c.data);
  if (replayInitChunk && chunksToSave[0] !== replayInitChunk) {
    chunksToSave.unshift(replayInitChunk);
  }
  const ext = mimeType.includes('mp4') ? 'mp4' : 'webm';
  const blob = new Blob(chunksToSave, { type: mimeType || 'video/webm' });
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
