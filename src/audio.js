// 背景音乐 + 升空/爆炸音效（WebAudio）。音频文件缺失时自动降级：BGM 静音，升空与爆炸用合成音代替
export class AudioManager {
  constructor({ bgm = [], crowd = [], booms = [], launches = [] } = {}) {
    this.bgmUrls = bgm;
    this.crowdUrls = crowd;
    this.boomUrls = booms;
    this.launchUrls = launches;
    this.ctx = null;
    this.master = null;
    this.bgmBuffer = null;
    this.crowdBuffer = null;
    this.boomBuffers = [];
    this.launchBuffers = [];
    this.noiseBuffer = null;
    this.bgmSource = null;
    this.bgmGain = null;
    this.crowdSource = null;
    this.wantBgm = false;
    this.lastBoomAt = -1;
    this.bgmVolume = 0.5;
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
            this.bgmBuffer = buf;
            if (this.wantBgm) this.startBgm();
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

  // 必须在用户点击后调用：解锁 AudioContext 并开始播放 BGM
  async unlock() {
    this.wantBgm = true;
    if (!this.ctx) return;
    try {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
    } catch {
      /* ignore */
    }
    this.startBgm();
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

  startBgm() {
    if (!this.ctx || !this.bgmBuffer || this.bgmSource) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.bgmBuffer;
    src.loop = true;
    const g = this.ctx.createGain();
    const t = this.ctx.currentTime;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(this.bgmVolume, t + 1.6);
    src.connect(g).connect(this.master);
    src.start();
    this.bgmSource = src;
    this.bgmGain = g;
  }

  // 人群倒计时人声（同步 BGM）：整段播放一次，与烟花发射/爆炸音效叠加，不循环
  startCrowd() {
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
    if (!this.ctx || this.ctx.state !== 'running') return;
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
      src.connect(g).connect(this.master);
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
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  boom(power = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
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
      src.connect(g).connect(this.master);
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
    osc.connect(og).connect(this.master);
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
    noise.connect(lp).connect(ng).connect(this.master);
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
