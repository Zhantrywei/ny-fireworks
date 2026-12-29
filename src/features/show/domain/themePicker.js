// 每次开始/重播随机抽一套主题，且不与上一次连续重复
export function pickThemeIndex(themeCount, lastIndex, rng = Math.random) {
  const n = Math.max(0, Math.floor(themeCount));
  if (!n) return -1;
  if (n > 1 && lastIndex >= 0) {
    return (lastIndex + 1 + Math.floor(rng() * (n - 1))) % n;
  }
  return Math.floor(rng() * n);
}
