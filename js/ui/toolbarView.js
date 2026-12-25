// toolbarView.js - UI management for device selection, stream, capture, and filter controls
import { bus } from '../core/eventBus.js';
import { storage } from '../core/storage.js';

const formatDuration = sec =>
  `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

const matchDevice = (list, savedId, savedLabel) =>
  (savedId && list.find(d => d.deviceId === savedId)) ||
  (savedLabel && list.find(d => d.label && d.label === savedLabel)) || list[0];

const icon = name => `<svg class="icon icon-rec" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
const RECORD_IDLE = `${icon('record')} Record <span class="hotkey">R</span>`;

export function initToolbarView() {
  const $ = id => document.getElementById(id);
  const [videoSelect, audioSelect, resolutionSelect, fpsSelect] = ['videoSelect', 'audioSelect', 'resolutionSelect', 'fpsSelect'].map($);
  const [startBtn, stopBtn, fullscreenBtn, muteBtn] = ['startBtn', 'stopBtn', 'fullscreenBtn', 'muteBtn'].map($);
  const [volumeSlider, volumeText, snapshotBtn, recordBtn] = ['volumeSlider', 'volumeText', 'snapshotBtn', 'recordBtn'].map($);
  const [replayArmBtn, replayBtn, filterSelect] = ['replayArmBtn', 'replayBtn', 'filterSelect'].map($);

  let isMuted = false, isStreaming = false, pendingStreamRestart = false, replayArmed = false;

  const saveDevices = () => {
    const vOpt = videoSelect.selectedOptions[0], aOpt = audioSelect.selectedOptions[0];
    storage.saveLastDevices({
      videoId: videoSelect.value, videoLabel: vOpt ? vOpt.text : '',
      audioId: audioSelect.value, audioLabel: aOpt ? aOpt.text : ''
    });
  };

  function triggerStart() {
    const resVal = resolutionSelect.value;
    if (!resVal || !videoSelect.value) return;
    saveDevices();
    const [w, h] = resVal.split('x').map(Number);
    bus.emit('cmd:start-stream', {
      videoId: videoSelect.value, audioId: audioSelect.value,
      width: w, height: h, fps: fpsSelect.value ? Number(fpsSelect.value) : undefined
    });
  }

  if (volumeSlider && muteBtn && volumeText) {
    const emitVol = () => {
      volumeText.textContent = `${volumeSlider.value}%`;
      bus.emit('cmd:set-volume', { volume: Number(volumeSlider.value) / 100, muted: isMuted });
    };
    volumeSlider.oninput = emitVol;
    muteBtn.onclick = () => {
      isMuted = !isMuted;
      muteBtn.textContent = isMuted ? 'Unmute' : 'Mute';
      muteBtn.classList.toggle('muted', isMuted);
      emitVol();
    };
  }

  videoSelect.onchange = () => {
    saveDevices();
    if (isStreaming) {
      pendingStreamRestart = true;
      bus.emit('cmd:stop-stream', null);
      setTimeout(() => bus.emit('cmd:probe-camera', { videoId: videoSelect.value }), 50);
    } else {
      bus.emit('cmd:probe-camera', { videoId: videoSelect.value });
    }
  };

  audioSelect.onchange = () => { saveDevices(); if (isStreaming) triggerStart(); };
  resolutionSelect.onchange = () => { if (isStreaming) triggerStart(); };
  fpsSelect.onchange = () => { if (isStreaming) triggerStart(); };

  startBtn.onclick = triggerStart;
  stopBtn.onclick = () => bus.emit('cmd:stop-stream', null);
  fullscreenBtn.onclick = () => bus.emit('cmd:toggle-fullscreen', null);

  if (snapshotBtn) snapshotBtn.onclick = () => bus.emit('cmd:take-snapshot', null);
  if (recordBtn) recordBtn.onclick = () => bus.emit('cmd:toggle-record', null);
  if (replayArmBtn) replayArmBtn.onclick = () => bus.emit('cmd:toggle-replay-buffer', null);
  if (replayBtn) replayBtn.onclick = () => bus.emit('cmd:save-replay', null);
  if (filterSelect) {
    filterSelect.onchange = () => bus.emit('cmd:set-filter', { preset: filterSelect.value });
  }

  // Hand focus back after each choice, otherwise hotkeys and cursor auto-hide stay blocked
  document.addEventListener('change', e => { if (e.target.tagName === 'SELECT') e.target.blur(); });
  volumeSlider.addEventListener('pointerup', () => volumeSlider.blur());

  window.addEventListener('beforeunload', e => {
    if (recordBtn.classList.contains('recording')) e.preventDefault();
  });

  window.addEventListener('keydown', e => {
    if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.activeElement?.tagName === 'SELECT') return;
    const k = e.key?.toLowerCase();
    if (k === 's') bus.emit('cmd:take-snapshot', null);
    else if (k === 'r') bus.emit('cmd:toggle-record', null);
    else if (k === 'p') bus.emit('cmd:save-replay', null);
  });

  bus.on('evt:devices-updated', ({ cameras, mics }) => {
    const last = storage.getLastDevices();
    videoSelect.innerHTML = audioSelect.innerHTML = '';
    cameras.forEach(c => videoSelect.add(new Option(c.label, c.deviceId)));
    mics.forEach(m => audioSelect.add(new Option(m.label, m.deviceId)));
    const c = last ? matchDevice(cameras, last.videoId, last.videoLabel) : cameras[0];
    const m = last ? matchDevice(mics, last.audioId, last.audioLabel) : mics[0];
    if (c) videoSelect.value = c.deviceId;
    if (m) audioSelect.value = m.deviceId;
  });

  bus.on('evt:resolutions-probed', ({ resolutions, savedPref }) => {
    resolutionSelect.innerHTML = '';
    resolutions.forEach(r => resolutionSelect.add(new Option(r.label, r.value)));
    if (savedPref) {
      const targetVal = `${savedPref.width}x${savedPref.height}`;
      if (Array.from(resolutionSelect.options).some(o => o.value === targetVal)) {
        resolutionSelect.value = targetVal;
      }
      const fps = String(Math.round(savedPref.fps || 0)); // Devices report rates such as 59.94
      fpsSelect.value = Array.from(fpsSelect.options).some(o => o.value === fps) ? fps : '';
    }
    startBtn.disabled = isStreaming;
    if (pendingStreamRestart) {
      pendingStreamRestart = false;
      triggerStart();
    }
  });

  const setRunning = running => {
    isStreaming = running;
    startBtn.disabled = running;
    stopBtn.disabled = !running;
    if (snapshotBtn) snapshotBtn.disabled = !running;
    if (recordBtn) {
      recordBtn.disabled = !running;
      if (!running) {
        recordBtn.classList.remove('recording');
        recordBtn.innerHTML = RECORD_IDLE;
      }
    }
    if (replayArmBtn) replayArmBtn.disabled = !running;
    if (replayBtn) replayBtn.disabled = !running || !replayArmed;
  };

  bus.on('evt:stream-started', () => setRunning(true));
  bus.on('evt:stream-stopped', () => setRunning(false));

  bus.on('evt:record-state', ({ recording, durationSec }) => {
    if (!recordBtn) return;
    recordBtn.classList.toggle('recording', recording);
    recordBtn.innerHTML = recording ? `${icon('stop')} Stop (${formatDuration(durationSec)}) <span class="hotkey">R</span>` : RECORD_IDLE;
  });

  bus.on('evt:replay-buffer-state', ({ armed }) => {
    replayArmed = armed;
    if (replayArmBtn) {
      replayArmBtn.classList.toggle('armed', armed);
      replayArmBtn.title = armed ? '30s Buffer Active (Click to disable and save CPU)' : 'Click to enable 30s Buffer';
    }
    if (replayBtn) replayBtn.disabled = !isStreaming || !armed;
  });
}
