import { TIMELINE, FINALE_SCHEDULE } from '../../../config/show.js';
import { RECORD_FADE } from '../../../config/recording.js';

// 终章照片时段结束锚点 E：完整演出尽量对齐 60 秒，且音乐淡出结束要早于 BGM 实际结束
export function computeFinaleAnchor(
  bgmDuration,
  { timeline = TIMELINE, schedule = FINALE_SCHEDULE, recordFade = RECORD_FADE } = {},
) {
  const F = timeline.finaleLaunch;
  const tail = timeline.finaleReplayDelay + recordFade.duration + recordFade.holdBlack;
  const duration =
    Number.isFinite(bgmDuration) && bgmDuration > 0 ? bgmDuration : schedule.targetDuration + schedule.bgmEndGuard;
  const targetEnd = Math.min(schedule.targetDuration, duration - schedule.bgmEndGuard);
  return Math.round(Math.max(F + 2, targetEnd - tail) * 1000) / 1000;
}

// 照片按时段均匀排布，空余时段穿插普通烟花；<10 张单张/轮，>=10 张双张/轮（奇数末张单人）
export function buildFinaleSchedule(photoCount, bgmDuration, options = {}) {
  const { timeline = TIMELINE, schedule = FINALE_SCHEDULE, recordFade = RECORD_FADE } = options;
  const F = timeline.finaleLaunch;
  const duration = Number.isFinite(bgmDuration) && bgmDuration > 0 ? bgmDuration : schedule.targetDuration;
  const anchor = computeFinaleAnchor(duration, { timeline, schedule, recordFade });
  const perRound = photoCount < schedule.singlePhotoLimit ? 1 : 2;
  const rounds = Math.max(1, Math.ceil(photoCount / perRound));
  const slotCount = Math.max(schedule.minSlots, rounds);
  const gap = (anchor - F) / (slotCount - 1);
  const slotTimes = Array.from({ length: slotCount }, (_, i) => F + i * gap);
  const photoSlotIndices = [];
  if (slotCount === rounds) {
    for (let i = 0; i < slotCount; i++) photoSlotIndices.push(i);
  } else {
    for (let j = 0; j < rounds; j++) {
      const idx = rounds === 1 ? Math.floor((slotCount - 1) / 2) : Math.round((j * (slotCount - 1)) / (rounds - 1));
      photoSlotIndices.push(idx);
    }
  }
  return { F, anchor, bgmDuration: duration, perRound, rounds, slotCount, gap, slotTimes, photoSlotIndices };
}

export function shuffleWithRng(list, rng = Math.random) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 选择终章要展示的照片：0 表示全部；'name' 保持上传顺序，'random' 每次随机洗牌
export function selectFinalePhotos(
  photos,
  { maxCount = 0, order = 'name', rng = Math.random } = {},
) {
  const list = Array.isArray(photos) ? photos.slice() : [];
  const ordered = order === 'random' ? shuffleWithRng(list, rng) : list;
  const want = maxCount > 0 ? Math.min(maxCount, ordered.length) : ordered.length;
  return ordered.slice(0, want);
}
