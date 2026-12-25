// app.js - Main application bootstrap and module coordinator
import { bus } from './core/eventBus.js';
import './services/deviceService.js';
import './services/streamService.js';
import './services/audioService.js';
import { setDownloadHandler } from './services/recordService.js';
import { initToolbarView } from './ui/toolbarView.js';
import { initStageView } from './ui/stageView.js';
import { initHudView } from './ui/hudView.js';

// Setup file export handler for snapshots and recordings
setDownloadHandler((blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) {
      document.body.removeChild(a);
    }
    URL.revokeObjectURL(url);
  }, 60000);
});

// Initialize DOM views
initToolbarView();
initStageView();
initHudView();

// Register ServiceWorker for full PWA offline operation
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(err => {
      console.warn('[PWA] ServiceWorker registration failed:', err);
    });
  });
}

// Trigger device discovery and handshake
bus.emit('cmd:init-devices', null);
