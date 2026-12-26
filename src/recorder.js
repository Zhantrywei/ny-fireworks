// 采集画质档位：分辨率约束 + 帧率 + 码率。4K 级分辨率下码率给不够，Chrome 的屏幕共享编码器会同时掉帧和压画质
const PROFILES = {
  // 高清：1080p 60fps，12 Mbps（约 0.1 bit/像素）
  hd: { width: 1920, height: 1080, frameRate: 60, bitrate: 12_000_000 },
  // 超清 4K：3840×2160 30fps，24 Mbps（文件更大）
  uhd: { width: 3840, height: 2160, frameRate: 30, bitrate: 24_000_000 },
};

// 标签页录屏：用 getDisplayMedia 采集当前标签页（画面 + 标签页音频），MediaRecorder 录制，停止时自动下载
const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

export class ScreenRecorder {
  constructor({ onSaved = null, onFail = null } = {}) {
    this.onSaved = onSaved;
    this.onFail = onFail;
    this.stream = null;
    this.mediaRecorder = null;
    this.chunks = [];
    this.mimeType = '';
    this.active = false;
    this.finished = false;
  }

  static supported() {
    return !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia && typeof MediaRecorder !== 'undefined');
  }

  static pickMime() {
    if (typeof MediaRecorder === 'undefined') return '';
    return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  }

  // 弹出浏览器共享选择器并开始录制；用户取消或失败返回 false
  async start(quality = 'hd') {
    if (!ScreenRecorder.supported()) return false;
    const p = PROFILES[quality] || PROFILES.hd;
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: p.width },
          height: { ideal: p.height },
          frameRate: { ideal: p.frameRate, max: p.frameRate },
        },
        audio: true,
        preferCurrentTab: true,
        selfBrowserSurface: 'include',
        monitorTypeSurfaces: 'exclude',
      });
    } catch {
      return false;
    }
    const mimeType = ScreenRecorder.pickMime();
    let mr;
    try {
      mr = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: p.bitrate,
      });
    } catch {
      for (const t of stream.getTracks()) t.stop();
      return false;
    }
    this.stream = stream;
    this.mediaRecorder = mr;
    this.mimeType = mr.mimeType || mimeType || 'video/webm';
    this.chunks = [];
    this.finished = false;
    this.active = true;
    mr.ondataavailable = (e) => {
      if (e.data && e.data.size) this.chunks.push(e.data);
    };
    mr.onstop = () => this.finish();
    for (const track of stream.getTracks()) {
      // 用户在浏览器共享横幅点“停止共享”时同步收尾
      track.addEventListener('ended', () => this.stop());
    }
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

  finish() {
    if (this.finished) return;
    this.finished = true;
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    this.mediaRecorder = null;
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
