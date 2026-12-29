import { MEDIA_LIMITS } from '../../../config/media.js';
import { clampVolumeScale } from '../domain/bgmRules.js';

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
  return clampVolumeScale(value, MEDIA_LIMITS.maxBgmVolumeScale);
}

export function saveBgmVolume(value) {
  const clamped = clampVolumeScale(value, MEDIA_LIMITS.maxBgmVolumeScale);
  return runRequest(META_STORE, 'readwrite', (store) => store.put({ key: BGM_VOLUME_KEY, value: clamped }));
}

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
