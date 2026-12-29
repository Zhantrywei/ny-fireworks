import { MEDIA_LIMITS } from '../../../config/media.js';
import { validatePhotoFile } from '../domain/photoRules.js';

let lastCreatedAt = 0;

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

export async function processPhotoFile(file, limits = MEDIA_LIMITS) {
  validatePhotoFile(file, limits);
  let decoded;
  try {
    decoded = await decodeImageSource(file);
  } catch {
    throw new Error('无法识别这张图片，请换一张 JPG / PNG / WebP 图片');
  }
  try {
    const display = resizeToCanvas(decoded.source, decoded.width, decoded.height, limits.maxPhotoEdge);
    const thumb = resizeToCanvas(decoded.source, decoded.width, decoded.height, limits.thumbEdge);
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
