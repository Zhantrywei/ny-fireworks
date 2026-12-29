import { MEDIA_LIMITS } from '../../config/media.js';

// 背景音乐 + 升空/爆炸音效（WebAudio）。音频文件缺失时自动降级：BGM 静音，升空与爆炸用合成音代替
export class AudioManager {
  constructor({ bgm = [], crowd = [], booms = [], launches = [], bgmVolume = 0.42, bgmFadeIn = 1.2 } = {}) {
    this.bgmUrls = bgm;
    this.crowdUrls = crowd;
    this.boomUrls = booms;
    this.launchUrls = launches;
    this.ctx = null;
    this.master = null;
    this.bgmBus = null;
    this.bgmBuffer = null;
    this.builtinBgmBuffer = null;
    this.customBgmActive = false;
    this.customBgmVolume = 1;
    this.crowdBuffer = null;
    this.boomBuffers = [];
    this.launchBuffers = [];
    this.noiseBuffer = null;
    this.bgmSource = null;
    this.bgmGain = null;
    this.bgmFading = null;
    this.bgmStartAt = 0;
    this.crowdSource = null;
    this.wantBgm = false;
    this.sfxBus = null;
    this.sfxMuted = false;
    this.lastBoomAt = -1;
    this.bgmVolume = bgmVolume;
    this.bgmFadeIn = bgmFadeIn;
    this.crowdVolume = 0.95;
    this.sfxVolume = 0.85;
  }

  async init() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
    } catch {
      return;
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = this.sfxMuted ? 0 : 1;
    this.sfxBus.connect(this.master);
    if (typeof this.ctx.createDynamicsCompressor === 'function') {
      const limiter = this.ctx.createDynamicsCompressor();
      limiter.threshold.value = -3;
      limiter.knee.value = 6;
      limiter.ratio.value = 12;
      limiter.attack.value = 0.003;
      limiter.release.value = 0.25;
      limiter.connect(this.master);
      this.bgmBus = limiter;
    } else {
      this.bgmBus = this.master;
    }
    this.noiseBuffer = this.makeNoise();

    const load = async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`audio fetch failed: ${url}`);
      const ab = await res.arrayBuffer();
      return this.ctx.decodeAudioData(ab);
    };
    const jobs = [];
    if (this.bgmUrls.length) {
      jobs.push(
        load(this.bgmUrls[0])
          .then((buf) => {
            this.builtinBgmBuffer = buf;
            if (!this.bgmBuffer) this.bgmBuffer = buf;
            if (this.wantBgm && this.bgmBuffer === buf) this.startBgm();
          })
          .catch(() => {}),
      );
    }
    for (const url of this.crowdUrls) {
      if (this.crowdBuffer) break;
      jobs.push(
        load(url)
          .then((buf) => {
            this.crowdBuffer = this.crowdBuffer || buf;
          })
          .catch(() => {}),
      );
    }
    for (const url of this.boomUrls) {
      jobs.push(
        load(url)
          .then((buf) => this.boomBuffers.push(buf))
          .catch(() => {}),
      );
    }
    for (const url of this.launchUrls) {
      jobs.push(
        load(url)
          .then((buf) => this.launchBuffers.push(buf))
          .catch(() => {}),
      );
    }
    await Promise.all(jobs);
  }

  // 解码用户上传的本地 BGM（File/Blob），返回 AudioBuffer 供试听时长与后续播放
  async decodeAudioBlob(blob) {
    if (!this.ctx) throw new Error('当前浏览器不支持音频播放');
    const ab = await blob.arrayBuffer();
    return this.ctx.decodeAudioData(ab);
  }

  setBgmBuffer(buffer) {
    if (!buffer) return;
    this.bgmBuffer = buffer;
    this.customBgmActive = true;
    this.applyBgmGain();
  }

  useBuiltinBgm() {
    if (this.builtinBgmBuffer) this.bgmBuffer = this.builtinBgmBuffer;
    this.customBgmActive = false;
    this.applyBgmGain();
  }

  setCustomBgmVolume(value) {
    const n = Number(value);
    this.customBgmVolume = Number.isFinite(n) ? Math.min(MEDIA_LIMITS.maxBgmVolumeScale, Math.max(0, n)) : 1;
    this.applyBgmGain();
  }

  effectiveBgmVolume() {
    return Math.max(0, this.bgmVolume * (this.customBgmActive ? this.customBgmVolume : 1));
  }

  applyBgmGain() {
    const g = this.bgmGain;
    if (!this.ctx || !g) return;
    const t = this.ctx.currentTime;
    const target = this.effectiveBgmVolume();
    const param = g.gain;
    try {
      if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(t);
      else {
        param.cancelScheduledValues(t);
        param.setValueAtTime(param.value, t);
      }
      param.linearRampToValueAtTime(target, t + 0.1);
    } catch {
      param.value = target;
    }
  }

  bgmDuration() {
    return this.bgmBuffer ? this.bgmBuffer.duration : 0;
  }

  // 引导期间静音烟花音效：静音时换掉 SFX 总线，立即掐断仍在播放的升空/爆炸尾音
  setSfxMuted(muted) {
    const on = !!muted;
    if (this.sfxMuted === on) return;
    this.sfxMuted = on;
    if (!this.ctx || !this.master) return;
    const prev = this.sfxBus;
    if (prev) {
      try {
        prev.disconnect();
      } catch {
        /* ignore */
      }
    }
    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = on ? 0 : 1;
    this.sfxBus.connect(this.master);
  }

  // 必须在用户点击后调用：解锁 AudioContext（BGM 由 startShow 里的 startBgm 从头播放）
  async unlock() {
    this.wantBgm = true;
    if (!this.ctx) return;
    try {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
    } catch {
      /* ignore */
    }
  }

  // 页面隐藏时暂停音频时钟（BGM/人声/音效一起冻结），回到前台再恢复，避免演出时间轴在后台空跑
  async suspendForBackground() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    try {
      await this.ctx.suspend();
    } catch {
      /* ignore */
    }
  }

  async resumeFromBackground() {
    if (!this.ctx || this.ctx.state === 'running' || this.ctx.state === 'closed') return;
    try {
      await this.ctx.resume();
    } catch {
      /* ignore */
    }
  }

  // 画布流录制的音轨：把总输出（BGM + 人声 + 升空/爆炸音效）接到 MediaStreamDestination，结束后 release 断开
  createRecordingStream() {
    if (!this.ctx || !this.master) return null;
    const dest = this.ctx.createMediaStreamDestination();
    this.master.connect(dest);
    return {
      stream: dest.stream,
      release: () => {
        try {
          this.master.disconnect(dest);
        } catch {
          /* ignore */
        }
        for (const t of dest.stream.getTracks()) t.stop();
      },
    };
  }

  // 从头播放 BGM（每次演出 / 重播都重新开始），记录音频时钟起点供节拍烟花对齐
  startBgm() {
    if (!this.ctx || !this.bgmBuffer) return false;
    this.stopBgm();
    const src = this.ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = false;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    const target = this.effectiveBgmVolume();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(target, t + this.bgmFadeIn);
    src.connect(g).connect(this.bgmBus || this.master);
    src.onended = () => {
      if (this.bgmSource === src) {
        this.bgmSource = null;
        this.bgmGain = null;
        this.bgmStartAt = 0;
      }
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
      try {
        g.disconnect();
      } catch {
        /* ignore */
      }
    };
    src.start(t);
    this.bgmSource = src;
    this.bgmGain = g;
    this.bgmStartAt = t;
    return true;
  }

  stopBgm() {
    const src = this.bgmSource;
    const g = this.bgmGain;
    const fading = this.bgmFading;
    this.bgmSource = null;
    this.bgmGain = null;
    this.bgmFading = null;
    this.bgmStartAt = 0;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* ignore */
      }
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (g) {
      try {
        g.disconnect();
      } catch {
        /* ignore */
      }
    }
    if (fading) {
      fading.src.onended = null;
      try {
        fading.src.stop();
      } catch {
        /* ignore */
      }
      try {
        fading.src.disconnect();
      } catch {
        /* ignore */
      }
      try {
        fading.g.disconnect();
      } catch {
        /* ignore */
      }
    }
  }

  // 出现「再看一次」时淡出 BGM
  fadeOutBgm(dur = 1.5) {
    const src = this.bgmSource;
    const g = this.bgmGain;
    if (!this.ctx || !src || !g) return;
    const t = this.ctx.currentTime;
    const fading = { src, g };
    this.bgmSource = null;
    this.bgmGain = null;
    this.bgmStartAt = 0;
    this.bgmFading = fading;
    const cleanup = () => {
      if (this.bgmFading === fading) this.bgmFading = null;
      try {
        src.disconnect();
      } catch {
        /* ignore */
      }
      try {
        g.disconnect();
      } catch {
        /* ignore */
      }
    };
    try {
      if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(t);
      else g.gain.cancelScheduledValues(t);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
      src.onended = cleanup;
      src.stop(t + dur + 0.05);
    } catch {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* ignore */
      }
      cleanup();
    }
  }

  // 距 BGM 开始播放的秒数（未在播放返回 null），节拍烟花用它对齐拍点
  bgmTime() {
    if (!this.ctx || !this.bgmSource) return null;
    return Math.max(0, this.ctx.currentTime - this.bgmStartAt);
  }

  // 人群倒计时人声（同步 BGM）：整段播放一次，与烟花发射/爆炸音效叠加，不循环
  startCrowd() {
    if (this.sfxMuted) return;
    this.stopCrowd();
    if (!this.ctx || !this.crowdBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.crowdBuffer;
    const g = this.ctx.createGain();
    g.gain.value = this.crowdVolume;
    src.onended = () => {
      if (this.crowdSource === src) this.crowdSource = null;
      src.disconnect();
      g.disconnect();
    };
    src.connect(g).connect(this.master);
    src.start();
    this.crowdSource = src;
  }

  stopCrowd() {
    if (!this.crowdSource) return;
    try {
      this.crowdSource.stop();
    } catch {
      /* ignore */
    }
    this.crowdSource = null;
  }

  // 火箭升空音效：按火箭飞行时长 dur 缩放播放速率，并在到达顶点时淡出，避免拖过爆炸声
  launch(power = 1, dur = 0.8) {
    if (this.sfxMuted || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (this.launchBuffers.length) {
      const buf = this.launchBuffers[(Math.random() * this.launchBuffers.length) | 0];
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const fit = Math.min(2.2, Math.max(0.8, buf.duration / Math.max(dur, 0.2)));
      src.playbackRate.value = fit * (0.95 + Math.random() * 0.1);
      const vol = this.sfxVolume * power * (0.7 + Math.random() * 0.25);
      const end = t + dur + 0.08;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.setValueAtTime(vol, end - 0.07);
      g.gain.linearRampToValueAtTime(0.0001, end);
      src.connect(g).connect(this.sfxBus || this.master);
      src.start(t);
      src.stop(end + 0.02);
    } else {
      this.synthLaunch(power, dur);
    }
  }

  synthLaunch(power = 1, dur = 0.8) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.1;
    bp.frequency.setValueAtTime(380, t);
    bp.frequency.exponentialRampToValueAtTime(1800, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.2 * power, t + dur * 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(bp).connect(g).connect(this.sfxBus || this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  boom(power = 1) {
    if (this.sfxMuted || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    if (now - this.lastBoomAt < 0.045) return;
    this.lastBoomAt = now;
    if (this.boomBuffers.length) {
      const buf = this.boomBuffers[(Math.random() * this.boomBuffers.length) | 0];
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = 0.92 + Math.random() * 0.18;
      const g = this.ctx.createGain();
      g.gain.value = this.sfxVolume * power * (0.72 + Math.random() * 0.28);
      src.connect(g).connect(this.sfxBus || this.master);
      src.start();
    } else {
      this.synthBoom(power);
    }
  }

  synthBoom(power = 1) {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(86, t);
    osc.frequency.exponentialRampToValueAtTime(36, t + 0.32);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.45 * power, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    osc.connect(og).connect(this.sfxBus || this.master);
    osc.start(t);
    osc.stop(t + 0.46);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    noise.loop = true;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1100, t);
    lp.frequency.exponentialRampToValueAtTime(160, t + 0.4);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.5 * power, t + 0.012);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.58);
    noise.connect(lp).connect(ng).connect(this.sfxBus || this.master);
    noise.start(t);
    noise.stop(t + 0.62);
  }

  makeNoise() {
    const len = Math.floor(this.ctx.sampleRate * 1);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }
}
