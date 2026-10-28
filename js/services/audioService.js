// audioService.js - Pure decoupled audio coordinator (Zero Web Audio interference)
import { bus } from '../core/eventBus.js';

function resetMeter() {
  bus.emit('evt:audio-meter', { level: 0 });
}

bus.on('evt:stream-stopped', resetMeter);
bus.on('cmd:stop-stream', resetMeter);

