// 画布流录制：画面取自合成画布的 captureStream，声音取自 WebAudio 的 MediaStreamDestination
import { RECORD_PROFILES } from '../../../config/recording.js';
import { pickMimeType } from '../domain/profiles.js';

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
    return pickMimeType();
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
