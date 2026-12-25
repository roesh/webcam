// recorderConfig.js - Pure helpers choosing recorder formats, bitrates, and file names

export function getBestMimeType(preferWebm = false) {
  const types = preferWebm
    ? ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
    : ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];
  return types.find(t => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(t)) || '';
}

// Browsers default to ~2.5 Mbps regardless of resolution, which starves 1080p60 motion (blur, dropped frames).
// 0.065 bits per pixel (1080p60 ≈ 8 Mbps) is the measured knee: higher rates mostly just grow the file.
export function getRecorderOptions(stream, mimeType) {
  const { width = 1920, height = 1080, frameRate = 60 } = stream.getVideoTracks()[0]?.getSettings() ?? {};
  const videoBitsPerSecond = Math.round(Math.max(4e6, width * height * frameRate * 0.065));
  return { ...(mimeType && { mimeType }), videoBitsPerSecond, audioBitsPerSecond: 192000 };
}

export const getExtension = mimeType => (mimeType.includes('mp4') ? 'mp4' : 'webm');

export function getTimestamp() {
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
