// hudView.js - Status spinner, feedback messages, video info, audio meter, and real FPS monitor
import { bus } from '../core/eventBus.js';

export function initHudView() {
  const enumStatus = document.getElementById('enumStatus');
  const enumText = document.getElementById('enumText');
  const info = document.getElementById('info');
  const chromeLinuxWarning = document.getElementById('chromeLinuxWarning');
  const audioMeterFill = document.getElementById('audioMeterFill');
  const video = document.getElementById('video');

  let currentSettings = null;
  let frameCallbackId = null;
  let frameCount = 0;
  let lastCalcTime = 0;
  let actualFps = null;

  // Check Chrome Linux resolution warning
  const ua = navigator.userAgent;
  const isChrome =
    ua.includes('Chrome') &&
    !ua.includes('Chromium') &&
    !ua.includes('Edg') &&
    !ua.includes('OPR');
  const isLinux = ua.includes('Linux');
  const isAndroid = ua.includes('Android');
  const isChromeOS = ua.includes('CrOS');
  const isMobile = navigator.maxTouchPoints > 1 || /Mobi|Mobile/i.test(ua);

  const isLinuxDesktopChrome = isChrome && isLinux && !isAndroid && !isChromeOS && !isMobile;
  if (isLinuxDesktopChrome && chromeLinuxWarning) {
    chromeLinuxWarning.style.display = 'block';
  }

  function updateInfoDisplay() {
    if (!currentSettings) {
      info.textContent = '';
      return;
    }
    const fpsText = actualFps !== null
      ? `${actualFps}fps (target ${currentSettings.frameRate || 'Auto'})`
      : `${currentSettings.frameRate || '?'}fps`;
    info.textContent = `Video: ${currentSettings.width}×${currentSettings.height} @ ${fpsText}`;
  }

  function startFpsMonitor() {
    stopFpsMonitor();
    if (!video || typeof video.requestVideoFrameCallback !== 'function') return;

    frameCount = 0;
    lastCalcTime = performance.now();

    const onFrame = now => {
      frameCount++;
      const elapsed = now - lastCalcTime;
      if (elapsed >= 1000) {
        actualFps = Math.round((frameCount * 1000) / elapsed);
        frameCount = 0;
        lastCalcTime = now;
        updateInfoDisplay();
      }
      frameCallbackId = video.requestVideoFrameCallback(onFrame);
    };

    frameCallbackId = video.requestVideoFrameCallback(onFrame);
  }

  function stopFpsMonitor() {
    if (frameCallbackId && video && typeof video.cancelVideoFrameCallback === 'function') {
      video.cancelVideoFrameCallback(frameCallbackId);
    }
    frameCallbackId = null;
    frameCount = 0;
    actualFps = null;
  }

  // Event Listeners
  bus.on('evt:status', ({ busy, text, isError }) => {
    enumStatus.classList.toggle('error', Boolean(isError));
    if (busy) {
      enumStatus.classList.add('busy');
    } else {
      enumStatus.classList.remove('busy');
    }
    enumText.textContent = text || '';
  });

  bus.on('evt:stream-started', ({ settings }) => {
    currentSettings = settings;
    updateInfoDisplay();
    startFpsMonitor();
  });

  bus.on('evt:stream-stopped', () => {
    stopFpsMonitor();
    currentSettings = null;
    info.textContent = '';
    if (audioMeterFill) {
      audioMeterFill.style.width = '0%';
    }
  });

  bus.on('evt:audio-meter', ({ level }) => {
    if (audioMeterFill) {
      audioMeterFill.style.width = `${Math.max(0, Math.min(100, level))}%`;
    }
  });
}
