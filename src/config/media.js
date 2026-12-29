export const MEDIA_LIMITS = {
  maxPhotos: 20,
  maxPhotoBytes: 10 * 1024 * 1024,
  maxPhotoEdge: 2048, // 展示用图片长边上限（等比缩小，不放大）
  thumbEdge: 480, // 缩略图长边上限
  maxBgmBytes: 50 * 1024 * 1024,
  maxBgmVolumeScale: 3, // 自定义 BGM 音量上限（100% = 现有混音基准，300% = 3 倍，经 BGM 支路软限幅保护）
  minBgmDuration: 55, // 秒；过短无法容纳内置开场、最多 20 张照片与终章收尾
  maxBeats: 2000,
};
