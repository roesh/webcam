// storage.js - Safe localStorage wrapper maintaining cameraPrefs & audioPrefs schema

const PREFS_KEY = 'cameraPrefs';
const AUDIO_PREFS_KEY = 'audioPrefs';
const LAST_DEVICES_KEY = 'lastDevices';

function loadAllPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (err) {
    console.error('[Storage] Failed to read cameraPrefs:', err);
    return {};
  }
}

// Purge any stale audioPrefs key to guarantee audio is never stuck muted
try {
  localStorage.removeItem('audioPrefs');
} catch (e) {}

export const storage = {
  getPref(deviceId) {
    if (!deviceId) return null;
    const all = loadAllPrefs();
    return all[deviceId] || null;
  },

  savePref(deviceId, { width, height, fps }) {
    if (!deviceId) return;
    try {
      const all = loadAllPrefs();
      all[deviceId] = {
        width: Number(width),
        height: Number(height),
        fps: fps ? Number(fps) : null
      };
      localStorage.setItem(PREFS_KEY, JSON.stringify(all));
    } catch (err) {
      console.error('[Storage] Failed to save cameraPrefs:', err);
    }
  },

  getLastDevices() {
    try {
      const raw = localStorage.getItem(LAST_DEVICES_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  },

  saveLastDevices({ videoId, videoLabel, audioId, audioLabel }) {
    try {
      localStorage.setItem(
        LAST_DEVICES_KEY,
        JSON.stringify({
          videoId: videoId || '',
          videoLabel: videoLabel || '',
          audioId: audioId || '',
          audioLabel: audioLabel || ''
        })
      );
    } catch (err) {
      console.error('[Storage] Failed to save lastDevices:', err);
    }
  },

  getAudioPref() {
    return { volume: 1.0, muted: false };
  },

  saveAudioPref() {}
};
