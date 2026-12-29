import { MEDIA_LIMITS } from '../../../config/media.js';

export function validatePhotoFile(file, limits = MEDIA_LIMITS) {
  if (!file || !file.size) throw new Error('图片文件为空');
  if (file.type && !file.type.startsWith('image/')) throw new Error('不是图片文件，请选择 JPG / PNG / WebP 等格式');
  if (file.size > limits.maxPhotoBytes) {
    const mb = Math.ceil(limits.maxPhotoBytes / (1024 * 1024));
    throw new Error(`单张图片不能超过 ${mb}MB，建议先用 Caesium 压缩`);
  }
}

export function applyPhotoOrder(records, ids) {
  if (!Array.isArray(ids) || !ids.length) return records;
  const rank = new Map();
  ids.forEach((id, index) => {
    if (typeof id === 'string' && !rank.has(id)) rank.set(id, index);
  });
  if (!rank.size) return records;
  const ordered = [];
  const rest = [];
  for (const record of records) (rank.has(record.id) ? ordered : rest).push(record);
  ordered.sort((a, b) => rank.get(a.id) - rank.get(b.id));
  return ordered.concat(rest);
}

export function reorderPhotoItems(items, ids) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const next = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (item) {
      next.push(item);
      byId.delete(id);
    }
  }
  for (const item of items) if (byId.has(item.id)) next.push(item);
  return next;
}
