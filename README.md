# WebCam Monitor 🎮📹

> Ultra-low latency, zero-dependency Web monitor & recorder designed for USB HDMI capture cards (Switch, consoles, cameras).

[![PWA Ready](https://img.shields.io/badge/PWA-Offline%20Ready-success.svg)](#)
[![Zero Dependency](https://img.shields.io/badge/dependencies-0-blue.svg)](#)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](#)

---

## ✨ Features

- **⚡ Ultra-Low Latency Direct Pipeline**: Hardware-direct video rendering via browser native `MediaStream` synthesis. No canvas blit delay.
- **🔊 Pure Raw Audio Passthrough**: Built-in DSP algorithms (`echoCancellation`, `noiseSuppression`, `autoGainControl`) are disabled to ensure crisp, lossless stereo gaming audio.
- **💾 30s Rolling Replay Buffer**: Capture clutch moments on-demand without writing huge video files to disk continuously.
- **📸 1-Click Native Snapshot & Recording**: Lossless full-resolution PNG snapshots and WebM/MP4 recording.
- **🎨 Realtime Display Tuning**: OLED Contrast, Full Dynamic Range, and Retro CRT scanline presets.
- **📱 PWA Offline Ready**: Installable directly from your browser as a standalone desktop app on Windows, macOS, Linux, ChromeOS, and mobile devices. Once installed, it works 100% offline without internet.

---

## 🚀 Quick Start (GitHub Pages)

Visit the deployed GitHub Pages URL in your browser:
```text
https://roesh.github.io/webcam/
```

1. Select your **Video** capture card and **Audio** input.
2. Select desired **Resolution** (e.g. 1080p, 720p) and **FPS** (60/30/Auto).
3. Click **Start** to begin monitoring.
4. (Optional) Click **Install WebCam Monitor** in your browser's address bar to install as a standalone desktop application.

---

## ⌨️ Shortcuts

- `Double Click Video`: Toggle fullscreen
- `S`: Take lossless screenshot
- `R`: Toggle video recording
- `P`: Save last 30-second replay buffer (when buffer is armed)

---

## 📄 License

MIT License.
