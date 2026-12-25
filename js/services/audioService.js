// audioService.js - Input level meter and 100%~300% volume boost
// Up to 100% the native <video> plays the sound untouched; above that stageView mutes it and the gain node takes over.
import { bus } from '../core/eventBus.js';

const FLOOR_DB = -60;
const INTERVAL_MS = 50;
const DECAY_PER_TICK = 6;
const RAMP_SEC = 0.015;

let context = null;
let boost = null;
let timer = null;
let volume = 1;
let muted = false;

function applyBoost() {
  if (!context) return;
  if (context.state === 'suspended') context.resume();
  boost.gain.setTargetAtTime(!muted && volume > 1 ? volume : 0, context.currentTime, RAMP_SEC);
}

function watchLevel(analyser) {
  const samples = new Float32Array(analyser.fftSize);
  let level = 0;
  timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const peak = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
    const db = peak > 0 ? 20 * Math.log10(peak) : FLOOR_DB;
    level = Math.max(0, level - DECAY_PER_TICK, Math.min(100, (1 - db / FLOOR_DB) * 100));
    bus.emit('evt:audio-meter', { level });
  }, INTERVAL_MS);
}

function stopAudio() {
  clearInterval(timer);
  timer = null;
  context?.close();
  context = boost = null;
  bus.emit('evt:audio-meter', { level: 0 });
}

function startAudio({ stream }) {
  stopAudio();
  if (!stream.getAudioTracks().length) return;

  context = new AudioContext({ latencyHint: 'interactive' });
  const source = context.createMediaStreamSource(stream);
  const analyser = context.createAnalyser();
  analyser.fftSize = 4096;
  boost = context.createGain();
  boost.gain.value = 0;
  source.connect(analyser);
  source.connect(boost).connect(context.destination);
  applyBoost();
  watchLevel(analyser);
}

bus.on('cmd:set-volume', payload => {
  volume = payload.volume;
  muted = payload.muted;
  applyBoost();
});
bus.on('evt:stream-started', startAudio);
bus.on('evt:stream-stopped', stopAudio);
bus.on('cmd:stop-stream', stopAudio);
