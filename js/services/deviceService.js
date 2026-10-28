// deviceService.js - Device enumeration, hotplugging, and capability probing
import { bus } from '../core/eventBus.js';
import { storage } from '../core/storage.js';

// Prioritize modern gaming capture resolutions (1080p, 720p, 1440p)
const COMMON_RESOLUTIONS = [
  [1920, 1080],
  [1280, 720],
  [2560, 1440],
  [1024, 576],
  [960, 540],
  [800, 450],
  [640, 480]
];

const FALLBACK_RESOLUTIONS = [
  { width: 1920, height: 1080, value: '1920x1080', label: '1920 × 1080 (FHD)' },
  { width: 1280, height: 720, value: '1280x720', label: '1280 × 720 (HD)' }
];

async function probeResolutions(videoId) {
  if (!videoId) return;

  let probeStream = null;
  const matched = [];

  try {
    probeStream = await navigator.mediaDevices.getUserMedia({
      video: { deviceId: { exact: videoId } }
    });
    const track = probeStream.getVideoTracks()[0];
    const caps = track?.getCapabilities ? track.getCapabilities() : null;

    if (caps && caps.width && caps.height) {
      for (const [w, h] of COMMON_RESOLUTIONS) {
        if (
          w >= caps.width.min &&
          w <= caps.width.max &&
          h >= caps.height.min &&
          h <= caps.height.max
        ) {
          matched.push({
            width: w,
            height: h,
            value: `${w}x${h}`,
            label: `${w} × ${h}`
          });
        }
      }
    }
  } catch (err) {
    console.warn('[DeviceService] Capability probe warning:', err);
  } finally {
    if (probeStream) {
      probeStream.getTracks().forEach(t => t.stop());
    }
  }

  const resolutions = matched.length > 0 ? matched : FALLBACK_RESOLUTIONS;
  let savedPref = storage.getPref(videoId);

  // If no previous preference, prioritize 1080p or 720p for Switch/consoles
  if (!savedPref && resolutions.length > 0) {
    const fhd = resolutions.find(r => r.width === 1920 && r.height === 1080);
    const hd = resolutions.find(r => r.width === 1280 && r.height === 720);
    const defaultRes = fhd || hd || resolutions[0];
    savedPref = { width: defaultRes.width, height: defaultRes.height, fps: 60 };
  }

  bus.emit('evt:resolutions-probed', { videoId, resolutions, savedPref });
  bus.emit('evt:status', { busy: false, text: 'Hardware Ready' });
}

async function enumerateDevices() {
  bus.emit('evt:status', { busy: true, text: 'Detecting cameras and microphones…' });

  let tempStream = null;
  try {
    tempStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  } catch (err) {
    console.warn('[DeviceService] Initial permission handshake notice:', err);
  } finally {
    if (tempStream) {
      tempStream.getTracks().forEach(t => t.stop());
    }
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const cameras = [];
    const mics = [];

    for (const d of devices) {
      if (d.kind === 'videoinput') {
        cameras.push({ deviceId: d.deviceId, label: d.label || `Camera (${d.deviceId.slice(0, 6)})` });
      } else if (d.kind === 'audioinput') {
        mics.push({ deviceId: d.deviceId, label: d.label || `Microphone (${d.deviceId.slice(0, 6)})` });
      }
    }

    bus.emit('evt:devices-updated', { cameras, mics });
    bus.emit('evt:status', {
      busy: false,
      text: `Found ${cameras.length} camera(s) and ${mics.length} microphone(s).`
    });

    const last = storage.getLastDevices();
    let targetCamera = cameras[0];
    if (last && (last.videoId || last.videoLabel)) {
      const match = cameras.find(c => c.deviceId === last.videoId) ||
                    cameras.find(c => c.label && last.videoLabel && c.label === last.videoLabel);
      if (match) targetCamera = match;
    }

    if (targetCamera) {
      await probeResolutions(targetCamera.deviceId);
    }
  } catch (err) {
    bus.emit('evt:status', {
      busy: false,
      text: 'Unable to enumerate devices. Please check permissions.',
      isError: true
    });
  }
}

// Bind command listeners
bus.on('cmd:init-devices', () => {
  enumerateDevices();
  if (navigator.mediaDevices) {
    navigator.mediaDevices.ondevicechange = () => enumerateDevices();
  }
});

bus.on('cmd:probe-camera', payload => {
  if (payload && payload.videoId) {
    probeResolutions(payload.videoId);
  }
});
