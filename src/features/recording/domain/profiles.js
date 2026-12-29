import { QUALITY_PROFILE_KEYS, RECORD_PROFILES, MIME_CANDIDATES } from '../../../config/recording.js';

export function resolveRecordingMode(orientation) {
  return orientation === 'rotated' ? 'rotated' : orientation === 'portrait' ? 'portrait' : 'landscape';
}

export function targetLayoutForMode(mode) {
  return mode === 'portrait' ? 'portrait' : 'landscape';
}

export function resolveRecordProfile(orientation, quality) {
  const mode = resolveRecordingMode(orientation);
  const keys = QUALITY_PROFILE_KEYS[mode] || QUALITY_PROFILE_KEYS.landscape;
  return RECORD_PROFILES[keys[quality]] || RECORD_PROFILES[keys.hd];
}

// 旋转横屏的输出画布是竖屏 9:16，但 3D 舞台本身按横屏 16:9 渲染后再旋转写入
export function recordingStagePixelSize(profile) {
  const baseW = profile.rotated ? profile.height : profile.width;
  const baseH = profile.rotated ? profile.width : profile.height;
  return {
    baseW,
    baseH,
    width: baseW * profile.renderScale,
    height: baseH * profile.renderScale,
  };
}

export function recordingCssSize(profile, box) {
  return {
    w: (box && box.w) || (profile.rotated ? profile.height : profile.width),
    h: (box && box.h) || (profile.rotated ? profile.width : profile.height),
  };
}

export function pickMimeType(candidates = MIME_CANDIDATES, isSupported) {
  const supported =
    isSupported ||
    (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
      ? (mime) => MediaRecorder.isTypeSupported(mime)
      : null);
  if (!supported) return '';
  return candidates.find((mime) => supported(mime)) || '';
}

export function is4kOptIn(search = '') {
  return new URLSearchParams(search).get('rec4k') === '1';
}
