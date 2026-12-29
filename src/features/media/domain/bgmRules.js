import { MEDIA_LIMITS } from '../../../config/media.js';

export function validateBgmFile(file, limits = MEDIA_LIMITS) {
  if (!file || !file.size) throw new Error('BGM 文件为空');
  const looksAudio = (file.type && file.type.startsWith('audio/')) || /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i.test(file.name || '');
  if (!looksAudio) throw new Error('请选择 MP3 / WAV / OGG / M4A 等音频文件作为 BGM');
  const maxMb = Math.round(limits.maxBgmBytes / (1024 * 1024));
  if (file.size > limits.maxBgmBytes) throw new Error(`BGM 文件不能超过 ${maxMb}MB`);
}

export function validateBeatsFile(file) {
  if (!file || !file.size) throw new Error('beats.json 文件为空');
  const name = file.name || '';
  if (!/\.json$/i.test(name) && !(file.type && /json/i.test(file.type))) throw new Error('请选择 .json 格式的节拍文件');
}

export function validateDecodedBgm(buffer, limits = MEDIA_LIMITS) {
  if (!buffer || !Number.isFinite(buffer.duration) || buffer.duration <= 0) {
    throw new Error('BGM 解码失败，请换一个音频文件');
  }
  if (buffer.duration < limits.minBgmDuration) {
    throw new Error(
      `BGM 时长过短（${buffer.duration.toFixed(1)}s），至少需要 ${limits.minBgmDuration} 秒，建议使用约 60 秒的音乐`,
    );
  }
}

export function clampVolumeScale(value, maxScale = MEDIA_LIMITS.maxBgmVolumeScale) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(maxScale, Math.max(0, n));
}

export function clampVolumePercent(pct, maxScale = MEDIA_LIMITS.maxBgmVolumeScale) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return null;
  const maxPct = maxScale * 100;
  return Math.min(maxPct, Math.max(0, Math.round(n)));
}
