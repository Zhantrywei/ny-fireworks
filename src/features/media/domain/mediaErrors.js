export function mediaErrorMessage(err, fallback = '操作失败，请重试') {
  if (err && (err.name === 'QuotaExceededError' || /quota|space/i.test(err.message || ''))) {
    return '浏览器本地存储空间不足，请删除部分照片或音乐后重试';
  }
  return (err && err.message) || fallback;
}
