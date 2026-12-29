// 画布流录制：画面取自合成画布的 captureStream，声音取自 WebAudio 的 MediaStreamDestination
// 录制档位；renderScale 为 3D 舞台渲染倍数（2 = 舞台按 2 倍分辨率渲染后再缩到输出尺寸）
// 横屏 / 竖屏 / 旋转横屏各两档，按打开时的屏幕方向自动选择对应档位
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
const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export class CanvasRecorder {
  constructor({ onSaved = null, onFail = null, onEnd = null } = {}) {
    this.onSaved = onSaved;
    this.onFail = onFail;
    this.onEnd = onEnd;
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.mimeType = '';
    this.active = false;
    this.finished = false;
  }

  static supported() {
    return (
      typeof MediaRecorder !== 'undefined' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  static pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  }

  // canvas：每帧绘制好的合成画布；audioMix：AudioManager.createRecordingStream() 的产物（可为空）；profile：RECORD_PROFILES 之一
  start(canvas, audioMix = null, profile = RECORD_PROFILES.hd) {
    if (!CanvasRecorder.supported() || !canvas) return false;
    const stream = canvas.captureStream(profile.fps);
    if (audioMix && audioMix.stream) {
      for (const track of audioMix.stream.getAudioTracks()) stream.addTrack(track);
    }
    const mimeType = CanvasRecorder.pickMime();
    let mr;
    try {
      mr = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: profile.bitrate,
        audioBitsPerSecond: 192_000,
      });
    } catch {
      for (const t of stream.getTracks()) t.stop();
      return false;
    }
    this.stream = stream;
    this.mediaRecorder = mr;
    this.mimeType = mr.mimeType || mimeType || 'video/webm';
    this.chunks = [];
    this.active = true;
    this.finished = false;
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size) this.chunks.push(e.data);
    };
    mr.onstop = () => this.finish();
    mr.onerror = () => this.stop();
    mr.start(1000);
    return true;
  }

  // 停止录制并自动保存；未在录制时为空操作
  stop() {
    if (!this.active) return;
    this.active = false;
    const mr = this.mediaRecorder;
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop();
      } catch {
        this.finish();
      }
    } else {
      this.finish();
    }
  }

  // 取消录制并丢弃已录数据；返回是否确实取消了进行中的录制
  cancel() {
    if (!this.active) return false;
    this.active = false;
    this.finished = true;
    const mr = this.mediaRecorder;
    this.mediaRecorder = null;
    if (mr) {
      mr.ondataavailable = null;
      mr.onstop = null;
      mr.onerror = null;
      if (mr.state !== 'inactive') {
        try {
          mr.stop();
        } catch {
          /* ignore */
        }
      }
    }
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.chunks = [];
    if (this.onEnd) this.onEnd();
    return true;
  }

  finish() {
    if (this.finished) return;
    this.finished = true;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.mediaRecorder = null;
    if (this.onEnd) this.onEnd();
    const type = this.mimeType || 'video/webm';
    const chunks = this.chunks;
    this.chunks = [];
    if (!chunks.length) {
      if (this.onFail) this.onFail('未录到画面，视频未保存');
      return;
    }
    const blob = new Blob(chunks, { type });
    const ext = /mp4/i.test(type) ? 'mp4' : 'webm';
    const name = `2027跨年烟花秀.${ext}`;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    if (this.onSaved) this.onSaved(name);
  }
}
