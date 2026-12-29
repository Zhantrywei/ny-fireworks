import { MEDIA_LIMITS } from '../../../config/media.js';

// ---------- beats.json 校验与归一化 ----------
const BEAT_EPS = 0.04;

function toSortedTimes(arr) {
  if (!Array.isArray(arr)) return [];
  const nums = [];
  for (const v of arr) {
    if ((typeof v !== 'number' && typeof v !== 'string') || (typeof v === 'string' && !v.trim())) continue;
    const n = Number(v);
    if (Number.isFinite(n) && n >= 0) nums.push(n);
  }
  nums.sort((a, b) => a - b);
  const out = [];
  for (const t of nums) {
    if (!out.length || t - out[out.length - 1] >= BEAT_EPS) out.push(t);
  }
  return out;
}

function deriveStrong(beats) {
  return beats.filter((_, i) => i % 4 === 0);
}

function matchStrong(candidates, beats) {
  if (!candidates.length || !beats.length) return [];
  const out = [];
  let bi = 0;
  let last = null;
  for (const s of candidates) {
    while (bi < beats.length && beats[bi] < s - 0.05) bi++;
    let best = null;
    for (let j = bi; j < beats.length && beats[j] <= s + 0.05; j++) {
      const d = Math.abs(beats[j] - s);
      if (d < 0.05 && (best == null || d < Math.abs(best - s))) best = beats[j];
    }
    if (best != null && best !== last) {
      out.push(best);
      last = best;
    }
  }
  return out;
}

// 解析并校验 beats.json；duration 有限时同时校验拍点是否落在 BGM 时长内
export function parseBeatsJson(text, duration = Infinity, { maxBeats = MEDIA_LIMITS.maxBeats } = {}) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('beats.json 内容为空');
  let raw;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('beats.json 不是有效的 JSON 文件');
  }
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.beats_sec)) {
    throw new Error('beats.json 缺少 beats_sec 拍点数组');
  }
  let beats = toSortedTimes(raw.beats_sec);
  if (!beats.length) throw new Error('beats.json 中没有有效的拍点（beats_sec）');
  if (beats.length > maxBeats) {
    throw new Error(`拍点过多（最多 ${maxBeats} 个），请检查 beats.json`);
  }
  const hasDuration = Number.isFinite(duration) && duration > 0;
  if (hasDuration) {
    beats = beats.filter((t) => t <= duration + 0.05);
    if (!beats.length) throw new Error('beats.json 的拍点时间都超出了 BGM 时长，请检查是否使用了对应音乐的节拍文件');
  }
  const rawStrong = toSortedTimes(raw.strong_beats_sec);
  let strong = matchStrong(rawStrong, beats);
  if (!strong.length) strong = deriveStrong(beats);

  const bpmRaw = Number(raw.bpm);
  let bpm = Number.isFinite(bpmRaw) && bpmRaw > 0 ? bpmRaw : 0;
  if (!bpm) {
    let sum = 0;
    let n = 0;
    for (let i = 1; i < beats.length; i++) {
      sum += beats[i] - beats[i - 1];
      n++;
    }
    bpm = n ? 60 / (sum / n) : 0;
  }
  const rawDur = Number(raw.duration_sec);
  return {
    bpm: Math.round(bpm * 100) / 100,
    duration_sec: hasDuration ? Math.round(duration * 1000) / 1000 : Number.isFinite(rawDur) ? rawDur : 0,
    beats_sec: beats,
    strong_beats_sec: strong,
  };
}
