// stageView.js - 100% Native <video> hardware audio & video direct playback
import { bus } from '../core/eventBus.js';

export function initStageView() {
  const videoContainer = document.getElementById('videoContainer');
  const video = document.getElementById('video');
  const pipBtn = document.getElementById('pipBtn');
  const standbyScreen = document.getElementById('standbyScreen');

  // Native <video> audio up to 100%; above that audioService plays the boosted signal instead
  let volume = 1, muted = false;
  const applyVolume = () => {
    video.volume = Math.min(1, volume);
    video.muted = muted || volume > 1;
  };

  bus.on('evt:stream-started', async ({ stream, settings }) => {
    video.srcObject = stream;
    applyVolume();

    videoContainer.classList.add('streaming');

    try {
      await video.play();
    } catch (err) {
      console.error('[StageView] video.play() error:', err);
    }

    const w = settings.width;
    const h = settings.height;
    video.style.aspectRatio = `${w} / ${h}`;
    videoContainer.style.aspectRatio = `${w} / ${h}`;
    videoContainer.style.width = '';
    videoContainer.style.height = '';

    if (pipBtn) pipBtn.disabled = false;
  });

  bus.on('evt:stream-stopped', () => {
    video.srcObject = null;
    videoContainer.classList.remove('streaming');
    if (pipBtn) pipBtn.disabled = true;
  });

  bus.on('cmd:set-volume', payload => {
    volume = payload.volume;
    muted = payload.muted;
    applyVolume();
  });

  if (standbyScreen) {
    standbyScreen.onclick = () => {
      const startBtn = document.getElementById('startBtn');
      if (startBtn && !startBtn.disabled) startBtn.click();
    };
  }

  const appLayout = document.querySelector('.app-layout') || document.documentElement;
  bus.on('cmd:toggle-fullscreen', async () => {
    try {
      if (!document.fullscreenElement) {
        await appLayout.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch (err) {
      console.warn('[StageView] Fullscreen error:', err);
    }
  });

  video.ondblclick = () => bus.emit('cmd:toggle-fullscreen', null);

  document.addEventListener('fullscreenchange', () => {
    const isFs = Boolean(document.fullscreenElement);
    document.body.classList.toggle('in-fullscreen', isFs);
    if (!isFs) {
      document.body.classList.remove('stage-idle');
    }
  });

  if (pipBtn) {
    pipBtn.onclick = async () => {
      try {
        if (document.pictureInPictureElement) {
          await document.exitPictureInPicture();
        } else if (document.pictureInPictureEnabled && video) {
          await video.requestPictureInPicture();
        }
      } catch (err) {
        console.warn('[StageView] PiP error:', err);
      }
    };
  }

  bus.on('cmd:set-filter', ({ preset }) => {
    videoContainer.classList.remove('filter-oled', 'filter-fullrange', 'filter-crt');
    if (preset && preset !== 'default') {
      videoContainer.classList.add(`filter-${preset}`);
    }
  });

  // Immersive Auto-Hide: cursor & dock fade out after 2.5s mouse idle during play
  let idleTimer = null;
  let isStreaming = false;

  const wakeStage = () => {
    clearTimeout(idleTimer);
    document.body.classList.remove('stage-idle');
    videoContainer.classList.remove('idle-hide');
    if (!isStreaming) return;
    idleTimer = setTimeout(() => {
      const el = document.activeElement;
      const isInput = el && (el.tagName === 'SELECT' || el.tagName === 'INPUT');
      if (isStreaming && !isInput) {
        document.body.classList.add('stage-idle');
        videoContainer.classList.add('idle-hide');
      }
    }, 2500);
  };

  ['mousemove', 'mousedown', 'keydown', 'touchstart'].forEach(evt => {
    window.addEventListener(evt, wakeStage, { passive: true });
  });

  const dock = document.querySelector('.deck-dock');
  const header = document.querySelector('.app-header');
  [dock, header].forEach(el => {
    if (!el) return;
    el.addEventListener('mouseenter', () => {
      clearTimeout(idleTimer);
      document.body.classList.remove('stage-idle');
      videoContainer.classList.remove('idle-hide');
    });
    el.addEventListener('mouseleave', () => {
      if (isStreaming) wakeStage();
    });
  });

  document.addEventListener('visibilitychange', () => {
    bus.emit('evt:visibility-change', document.visibilityState);
  });

  bus.on('evt:stream-started', () => {
    isStreaming = true;
    wakeStage();
  });

  bus.on('evt:stream-stopped', () => {
    isStreaming = false;
    clearTimeout(idleTimer);
    document.body.classList.remove('stage-idle');
    videoContainer.classList.remove('idle-hide');
  });
}

