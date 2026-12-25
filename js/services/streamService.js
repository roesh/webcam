// streamService.js - Direct getUserMedia matching original Camera Viewer_clean.html
import { bus } from '../core/eventBus.js';
import { storage } from '../core/storage.js';

let activeStream = null;
let activeVideoTrack = null;

let latestRequest = 0;
let wakeLock = null;

async function acquireWakeLock() {
  if ('wakeLock' in navigator) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    } catch (err) {}
  }
}

async function releaseWakeLock() {
  if (wakeLock) {
    try { await wakeLock.release(); } catch (err) {}
    wakeLock = null;
  }
}

function stopCurrentStream() {
  releaseWakeLock();
  bus.emit('evt:status', { busy: true, text: 'Stopping stream…' });
  try {
    if (activeStream) {
      activeStream.getTracks().forEach(track => track.stop());
    }
    activeStream = null;
    activeVideoTrack = null;
    bus.emit('evt:status', { busy: false, text: 'Stream stopped.' });
    bus.emit('evt:stream-stopped', null);
  } catch (err) {
    bus.emit('evt:status', { busy: false, text: 'Error stopping stream.', isError: true });
  }
}

async function openStream(video, audio) {
  try {
    return await navigator.mediaDevices.getUserMedia({ video, audio });
  } catch (err) {
    console.warn('[StreamService] Retrying without audio:', err);
    return navigator.mediaDevices.getUserMedia({ video, audio: false });
  }
}

function watchForUnplug(stream) {
  for (const track of stream.getTracks()) {
    track.addEventListener('ended', () => {
      if (stream !== activeStream) return;
      if (track.kind === 'video') stopCurrentStream();
      const text = track.kind === 'video' ? 'Camera disconnected.' : 'Audio input disconnected.';
      bus.emit('evt:status', { busy: false, text, isError: true });
    });
  }
}

async function startStream({ videoId, audioId, width, height, fps }) {
  stopCurrentStream();
  const request = ++latestRequest;
  bus.emit('evt:status', { busy: true, text: 'Starting stream…' });

  let stream = null;
  try {
    stream = await openStream({
      deviceId: { exact: videoId },
      width: { exact: Number(width) },
      height: { exact: Number(height) },
      frameRate: fps ? { ideal: Number(fps) } : undefined
    }, {
      ...(audioId && { deviceId: { exact: audioId } }),
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false
    });
  } catch (err) {
    console.error('[StreamService] getUserMedia failed:', err);
    if (request === latestRequest) {
      bus.emit('evt:status', { busy: false, text: `Unable to start stream: ${err.name}`, isError: true });
    }
    return;
  }
  if (request !== latestRequest) {
    stream.getTracks().forEach(track => track.stop()); // Superseded while the device was opening
    return;
  }

  activeStream = stream;
  watchForUnplug(stream);
  activeVideoTrack = activeStream.getVideoTracks()[0];
  const audioTrack = activeStream.getAudioTracks()[0];
  if (audioTrack) {
    audioTrack.enabled = true;
  }

  const actualSettings = activeVideoTrack ? activeVideoTrack.getSettings() : {};
  const settings = {
    videoId,
    audioId,
    width: actualSettings.width || Number(width),
    height: actualSettings.height || Number(height),
    frameRate: actualSettings.frameRate || (fps ? Number(fps) : null),
    audioLabel: audioTrack ? `${audioTrack.label}` : 'NO AUDIO'
  };

  storage.savePref(videoId, {
    width: settings.width,
    height: settings.height,
    fps: settings.frameRate
  });

  bus.emit('evt:status', { busy: false, text: `Streaming | Audio: ${settings.audioLabel}` });
  bus.emit('evt:stream-started', { stream: activeStream, settings });
  acquireWakeLock();
}

bus.on('cmd:start-stream', payload => {
  if (payload) startStream(payload);
});

bus.on('cmd:stop-stream', () => {
  latestRequest++;
  stopCurrentStream();
});

bus.on('evt:visibility-change', async state => {
  if (state === 'visible' && activeStream) {
    await acquireWakeLock();
  } else if (state === 'hidden') {
    await releaseWakeLock();
  }
});
