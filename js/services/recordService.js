// recordService.js - Native screenshot, video recording, and 30s replay buffer
import { bus } from '../core/eventBus.js';
import { trimWebm } from './webmTrimmer.js';
import { getBestMimeType, getExtension, getRecorderOptions, getTimestamp } from './recorderConfig.js';

let activeStream = null;
let downloadHandler = null;
let mediaRecorder = null;
let replayRecorder = null;
let replayBuffer = null; // { init, chunks } owned by the current replayRecorder

let replayArmed = false;

export const setDownloadHandler = fn => { downloadHandler = fn; };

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
  if (mediaRecorder?.state === 'recording') {
    mediaRecorder.stop();
    return;
  }
  if (!activeStream) {
    bus.emit('evt:status', { busy: false, text: 'No active stream to record.', isError: true });
    return;
  }
  const mimeType = getBestMimeType();
  const chunks = []; // Owned by this recorder, so a quick re-record cannot wipe the previous take
  try {
    const recorder = new MediaRecorder(activeStream, getRecorderOptions(activeStream, mimeType));
    recorder.ondataavailable = e => { if (e.data?.size > 0) chunks.push(e.data); };
    recorder.onerror = e => console.error('[RecordService] Recorder error:', e.error);
    recorder.start(1000);
    const startedAt = Date.now();
    const timer = setInterval(() => {
      const durationSec = Math.floor((Date.now() - startedAt) / 1000);
      if (mediaRecorder === recorder) bus.emit('evt:record-state', { recording: true, durationSec });
    }, 1000);
    recorder.onstop = () => {
      clearInterval(timer);
      if (mediaRecorder === recorder) bus.emit('evt:record-state', { recording: false, durationSec: 0 });
      if (chunks.length === 0) {
        bus.emit('evt:status', { busy: false, text: 'Recording was too short to save.', isError: true });
        return;
      }
      const filename = `record_${getTimestamp()}.${getExtension(mimeType)}`;
      downloadHandler?.(new Blob(chunks, { type: mimeType || 'video/webm' }), filename);
      bus.emit('evt:status', { busy: false, text: `Recording saved: ${filename}` });
    };
    mediaRecorder = recorder;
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
    replayRecorder = new MediaRecorder(activeStream, getRecorderOptions(activeStream, mimeType));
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
  } catch (err) {
    replayArmed = false;
    bus.emit('evt:replay-buffer-state', { armed: false });
    bus.emit('evt:status', { busy: false, text: '30s Buffer is not supported for this stream.', isError: true });
  }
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
    bus.emit('evt:status', { busy: false, text: '30s Buffer armed (buffering rolling clip)' });
    if (activeStream) startReplayBuffer();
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
  const blob = new Blob(parts, { type: mimeType || 'video/webm' });
  const filename = `replay_30s_${getTimestamp()}.${getExtension(mimeType)}`;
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
