import { MEDIA_LIMITS } from './config.js';

// 用户上传的照片、BGM、beats.json 全部存在浏览器本地 IndexedDB（不上传服务器）
const DB_NAME = 'ny-fireworks';
const DB_VERSION = 2;
const PHOTO_STORE = 'photos';
const MUSIC_STORE = 'music';
const META_STORE = 'meta';
const MUSIC_KEY = 'custom';
const PHOTO_ORDER_KEY = 'photoOrder';
const BGM_VOLUME_KEY = 'bgmVolume';
let dbPromise = null;
let lastCreatedAt = 0;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('当前浏览器不支持 IndexedDB，无法保存照片和音乐'));
      return;
    }
    let req;
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(MUSIC_STORE)) db.createObjectStore(MUSIC_STORE, { keyPath: 'key' });
      if (!db.objectStoreNames.contains(META_STORE)) db.createObjectStore(META_STORE, { keyPath: 'key' });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error('无法打开浏览器本地数据库'));
    };
    req.onblocked = () => {
      dbPromise = null;
      reject(new Error('本地数据库被其他页面占用，请关闭其他标签页后重试'));
    };
  });
  return dbPromise;
}

function runRequest(storeName, mode, makeReq) {
  return openDb().then(
    (db) =>
      new Promise((resolve, reject) => {
        let req;
        try {
          const tx = db.transaction(storeName, mode);
          req = makeReq(tx.objectStore(storeName));
          tx.oncomplete = () => resolve(req ? req.result : undefined);
          tx.onerror = () => reject(tx.error || (req && req.error) || new Error('本地存储读写失败'));
          tx.onabort = () => reject(tx.error || (req && req.error) || new Error('本地存储写入被中断，可能是空间不足'));
        } catch (err) {
          reject(err);
        }
      }),
  );
}

export function mediaErrorMessage(err, fallback = '操作失败，请重试') {
  if (err && (err.name === 'QuotaExceededError' || /quota|space/i.test(err.message || ''))) {
    return '浏览器本地存储空间不足，请删除部分照片或音乐后重试';
  }
  return (err && err.message) || fallback;
}

// ---------- 照片存取 ----------
export async function loadPhotos() {
  const list = await runRequest(PHOTO_STORE, 'readonly', (store) => store.getAll());
  return (list || []).filter((p) => p && p.id && p.blob).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export function savePhoto(record) {
  return runRequest(PHOTO_STORE, 'readwrite', (store) => store.put(record));
}

export function deletePhoto(id) {
  return runRequest(PHOTO_STORE, 'readwrite', (store) => store.delete(id));
}

export function clearPhotos() {
  return runRequest(PHOTO_STORE, 'readwrite', (store) => store.clear());
}

export async function loadPhotoOrder() {
  const record = await runRequest(META_STORE, 'readonly', (store) => store.get(PHOTO_ORDER_KEY));
  if (!record || !Array.isArray(record.ids)) return null;
  return record.ids.filter((id) => typeof id === 'string');
}

export function savePhotoOrder(ids) {
  const list = Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
  return runRequest(META_STORE, 'readwrite', (store) => store.put({ key: PHOTO_ORDER_KEY, ids: list }));
}

export function clearPhotoOrder() {
  return runRequest(META_STORE, 'readwrite', (store) => store.delete(PHOTO_ORDER_KEY));
}

export async function loadBgmVolume() {
  const record = await runRequest(META_STORE, 'readonly', (store) => store.get(BGM_VOLUME_KEY));
  const value = record && typeof record.value === 'number' ? record.value : NaN;
  if (!Number.isFinite(value)) return 1;
  return Math.min(MEDIA_LIMITS.maxBgmVolumeScale, Math.max(0, value));
}

export function saveBgmVolume(value) {
  const n = Number(value);
  const clamped = Number.isFinite(n) ? Math.min(MEDIA_LIMITS.maxBgmVolumeScale, Math.max(0, n)) : 1;
  return runRequest(META_STORE, 'readwrite', (store) => store.put({ key: BGM_VOLUME_KEY, value: clamped }));
}

// ---------- 自定义音乐存取 ----------
export async function loadCustomMusic() {
  const record = await runRequest(MUSIC_STORE, 'readonly', (store) => store.get(MUSIC_KEY));
  return record && record.beats && record.bgmBlob ? record : null;
}

export function saveCustomMusic(record) {
  return runRequest(MUSIC_STORE, 'readwrite', (store) => store.put({ ...record, key: MUSIC_KEY }));
}

export function clearCustomMusic() {
  return runRequest(MUSIC_STORE, 'readwrite', (store) => store.delete(MUSIC_KEY));
}

// ---------- 图片校验 / EXIF 摆正 / 缩放 / 缩略图 ----------
function makeId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function nextCreatedAt() {
  const now = Date.now();
  lastCreatedAt = Math.max(now, lastCreatedAt + 1);
  return lastCreatedAt;
}

async function decodeImageSource(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      if (bmp.width && bmp.height) {
        return { source: bmp, width: bmp.width, height: bmp.height, release: () => bmp.close && bmp.close() };
      }
      if (bmp.close) bmp.close();
    } catch {
      /* 旧浏览器不支持 imageOrientation 时退回 <img> 解码 */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image decode failed'));
      el.src = url;
    });
    if (!img.naturalWidth || !img.naturalHeight) throw new Error('image decode failed');
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, release: () => URL.revokeObjectURL(url) };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

function resizeToCanvas(source, width, height, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height, 0, 0, w, h);
  return { canvas, w, h };
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('图片处理失败，请换一张图片重试'))),
        type,
        quality,
      );
    } catch (err) {
      reject(err);
    }
  });
}

export async function processPhotoFile(file) {
  if (!file || !file.size) throw new Error('图片文件为空');
  if (file.type && !file.type.startsWith('image/')) throw new Error('不是图片文件，请选择 JPG / PNG / WebP 等格式');
  if (file.size > MEDIA_LIMITS.maxPhotoBytes) {
    const mb = Math.ceil(MEDIA_LIMITS.maxPhotoBytes / (1024 * 1024));
    throw new Error(`单张图片不能超过 ${mb}MB，建议先用 Caesium 压缩`);
  }
  let decoded;
  try {
    decoded = await decodeImageSource(file);
  } catch {
    throw new Error('无法识别这张图片，请换一张 JPG / PNG / WebP 图片');
  }
  try {
    const display = resizeToCanvas(decoded.source, decoded.width, decoded.height, MEDIA_LIMITS.maxPhotoEdge);
    const thumb = resizeToCanvas(decoded.source, decoded.width, decoded.height, MEDIA_LIMITS.thumbEdge);
    const [blob, thumbBlob] = await Promise.all([
      canvasToBlob(display.canvas, 'image/jpeg', 0.9),
      canvasToBlob(thumb.canvas, 'image/jpeg', 0.82),
    ]);
    display.canvas.width = display.canvas.height = 0;
    thumb.canvas.width = thumb.canvas.height = 0;
    return {
      id: makeId(),
      name: file.name || 'photo',
      createdAt: nextCreatedAt(),
      size: file.size,
      type: blob.type || 'image/jpeg',
      width: display.w,
      height: display.h,
      blob,
      thumb: thumbBlob,
    };
  } finally {
    decoded.release();
  }
}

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
export function parseBeatsJson(text, duration = Infinity) {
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
  if (beats.length > MEDIA_LIMITS.maxBeats) {
    throw new Error(`拍点过多（最多 ${MEDIA_LIMITS.maxBeats} 个），请检查 beats.json`);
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
