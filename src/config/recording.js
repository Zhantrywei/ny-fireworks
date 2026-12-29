// 录屏结尾：停在最后一帧渐暗到黑屏的时长（秒）与全黑保持时长（秒，确保末尾编码进黑帧）；duration 设为 0 关闭
export const RECORD_FADE = {
  duration: 1.5,
  holdBlack: 0.2,
};

// 旋转横屏录屏：开头整段播放逆时针旋转手机的引导视频（public/videos/rotate90.mp4），最后 crossfade 秒叠化到旋转 90° 的横屏演出
// 使用相对路径以兼容自定义域名根路径与 GitHub Pages 子路径部署
export const ROTATE_HINT = {
  src: './videos/rotate90.mp4',
  crossfade: 0.6,
  fallbackDuration: 3.07,
  readyTimeout: 2500,
};

// 录制档位；renderScale 为 3D 舞台渲染倍数（2 = 舞台按 2 倍分辨率渲染后再缩到输出尺寸）
// 横屏 / 竖屏 / 旋转横屏各三档（4K 档需链接参数 ?rec4k=1 开启）
export const RECORD_PROFILES = {
  // 1080p 横屏：2x 超采样（舞台 3840×2160 → 缩到 1920×1080），60fps，16 Mbps
  hd: { width: 1920, height: 1080, fps: 60, bitrate: 16_000_000, renderScale: 2 },
  // 2K 横屏：2560×1440 原生渲染，60fps，24 Mbps
  qhd: { width: 2560, height: 1440, fps: 60, bitrate: 24_000_000, renderScale: 1 },
  // 4K 横屏（需链接参数 ?rec4k=1 开启）：3840×2160 原生渲染，30fps，40 Mbps
  uhd: { width: 3840, height: 2160, fps: 30, bitrate: 40_000_000, renderScale: 1 },
  // 1080p 竖屏：1080×1920 原生渲染，30fps，12 Mbps（移动端编码更稳）
  portraitHd: { width: 1080, height: 1920, fps: 30, bitrate: 12_000_000, renderScale: 1 },
  // 2K 竖屏：1440×2560 原生渲染，30fps，20 Mbps
  portraitQhd: { width: 1440, height: 2560, fps: 30, bitrate: 20_000_000, renderScale: 1 },
  // 4K 竖屏（需链接参数 ?rec4k=1 开启）：2160×3840 原生渲染，30fps，40 Mbps
  portraitUhd: { width: 2160, height: 3840, fps: 30, bitrate: 40_000_000, renderScale: 1 },
  // 1080p 旋转横屏：横屏舞台 2x 超采样（3840×2160）→ 顺时针旋转 90° 缩到 1080×1920，30fps，12 Mbps
  rotatedHd: { width: 1080, height: 1920, fps: 30, bitrate: 12_000_000, renderScale: 2, rotated: true },
  // 2K 旋转横屏：横屏舞台 2560×1440 原生渲染 → 顺时针旋转 90° 到 1440×2560，30fps，20 Mbps
  rotatedQhd: { width: 1440, height: 2560, fps: 30, bitrate: 20_000_000, renderScale: 1, rotated: true },
  // 4K 旋转横屏（需链接参数 ?rec4k=1 开启）：横屏舞台 3840×2160 原生渲染 → 顺时针旋转 90° 到 2160×3840，30fps，40 Mbps
  rotatedUhd: { width: 2160, height: 3840, fps: 30, bitrate: 40_000_000, renderScale: 1, rotated: true },
};

// MediaRecorder 编码容器：优先 mp4（H.264 + AAC），不支持时回退 webm
export const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export const QUALITY_TEXT = {
  landscape: {
    hd: ['1080p 超采样', '60fps · 2x 渲染缩到 1080p（推荐）'],
    qhd: ['2K 2560×1440', '60fps · 原生渲染 · 文件更大'],
    '4k': ['4K 3840×2160', '30fps · 原生渲染 · 文件很大'],
  },
  portrait: {
    hd: ['1080p 竖屏', '30fps · 1080×1920（推荐）'],
    qhd: ['2K 竖屏', '30fps · 1440×2560 · 文件更大'],
    '4k': ['4K 竖屏', '30fps · 2160×3840 · 文件很大'],
  },
  rotated: {
    hd: ['1080p 旋转横屏', '30fps · 1080×1920 · 2x 渲染（推荐）'],
    qhd: ['2K 旋转横屏', '30fps · 1440×2560 · 文件更大'],
    '4k': ['4K 旋转横屏', '30fps · 2160×3840 · 文件很大'],
  },
};

export const QUALITY_PROFILE_KEYS = {
  landscape: { hd: 'hd', qhd: 'qhd', '4k': 'uhd' },
  portrait: { hd: 'portraitHd', qhd: 'portraitQhd', '4k': 'portraitUhd' },
  rotated: { hd: 'rotatedHd', qhd: 'rotatedQhd', '4k': 'rotatedUhd' },
};
