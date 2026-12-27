import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import assets from 'virtual:assets';
import { createWorld } from './world.js';
import { RocketSystem } from './fireworks/RocketSystem.js';
import { FireworkSystem, AMBIENT_PALETTE } from './fireworks/FireworkSystem.js';
import { AudioManager } from './audio.js';
import { CanvasRecorder, RECORD_PROFILES } from './recorder.js';
import { StageCompositor } from './composite.js';
import { makeTextPattern, makeSheepPattern, loadImage } from './patterns.js';
import { TEXT_STYLE, POS, SHEEP, TIMELINE, FINALE_PHOTO_COUNT, FINALE_PHOTO_ORDER, PHOTO_SLOTS, PHOTO_REVEAL, CROWD_BGM, BGM, BEAT_FIREWORKS } from './config.js';
import beats from './beats.json';

// ---------- 渲染器 / 相机 / 后期 ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 1100);
camera.position.set(0, 3, 36);
camera.rotation.x = THREE.MathUtils.degToRad(14); // 微微仰视，让海平线落在画面下 1/5 处

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.58, 0.5, 0.24);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

// ---------- 世界 / 烟花系统 / 音频 ----------
const world = createWorld(scene);
const audio = new AudioManager({
  bgm: assets.bgm,
  crowd: assets.crowd,
  booms: assets.booms,
  launches: assets.launches,
  bgmVolume: BGM.volume,
  bgmFadeIn: BGM.fadeIn,
});
const rockets = new RocketSystem(scene);
const fireworks = new FireworkSystem(scene, rockets, audio, world);
const audioReady = audio.init();

const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
let recording = false;
let recordCss = { w: 1920, h: 1080 };
let compositor = null;
let audioMix = null;

function updateViewport() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fireworks.setViewport(renderer.domElement.height, TAN_HALF_FOV);
  rockets.setViewport(renderer.domElement.height, TAN_HALF_FOV);
}
updateViewport();
window.addEventListener('resize', () => {
  // 录制期间固定 1920×1080 舞台，忽略全屏切换 / 窗口变化，避免画面尺寸突变
  if (!recording) updateViewport();
});

// 画布流录制期间：3D 舞台按 prof.renderScale 倍渲染（1080p 档为 2x = 3840×2160，再缩到 1920×1080；2K 档为 2560×1440 原生），
// 编码分辨率固定为档位输出尺寸，CSS 仍铺满窗口；全屏切换 / 窗口 resize 不会改动舞台尺寸
function applyRecordingStage(prof) {
  const rw = prof.width * prof.renderScale;
  const rh = prof.height * prof.renderScale;
  renderer.setPixelRatio(1);
  renderer.setSize(rw, rh, false);
  // 画布 CSS 铺满视口（全屏后视口尺寸可能与窗口不同，不能沿用像素内联宽高）
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  composer.setPixelRatio(1);
  composer.setSize(rw, rh);
  camera.aspect = prof.width / prof.height;
  camera.updateProjectionMatrix();
  fireworks.setViewport(rh, TAN_HALF_FOV);
  rockets.setViewport(rh, TAN_HALF_FOV);
}

function restoreStage() {
  recording = false;
  document.documentElement.classList.remove('recording');
  if (document.fullscreenElement && document.exitFullscreen) {
    try {
      document.exitFullscreen().catch(() => {});
    } catch {
      /* ignore */
    }
  }
  if (audioMix) {
    audioMix.release();
    audioMix = null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  composer.setPixelRatio(renderer.getPixelRatio());
  updateViewport();
}

// ---------- 预生成文字 / 小羊粒子图案 ----------
const textOpts = (opts) => ({ ...opts, fontStack: TEXT_STYLE.fontStack });
const patterns = {
  3: makeTextPattern('3', textOpts(TEXT_STYLE.countdown)),
  2: makeTextPattern('2', textOpts(TEXT_STYLE.countdown)),
  1: makeTextPattern('1', textOpts(TEXT_STYLE.countdown)),
  line1: makeTextPattern('2027', textOpts(TEXT_STYLE.line1)),
  line2: makeTextPattern('新年快乐', textOpts(TEXT_STYLE.line2)),
};
const sheepPatterns = SHEEP.variants.map((v) => makeSheepPattern({ ...SHEEP.pattern, ...v }));

// ---------- 照片预加载（public/photos） ----------
// 按 assets.photos 的下标存放（vite 已按文件名自然排序），不受异步加载完成先后影响
const photoImages = new Array(assets.photos.length);
assets.photos.forEach((url, idx) => {
  loadImage(url)
    .then((img) => {
      photoImages[idx] = { url, img };
    })
    .catch((err) => console.warn(err));
});

// ---------- 各类烟花的形状参数 ----------
// 文字类共用：小而清晰的点阵粒子（低重叠、低亮度），且不照亮天空、不喷烟雾，避免文字背后泛黄晕
const TEXT_SHAPE = {
  convergeStart: 0.16,
  convergeDur: 0.82,
  holdEnd: 2.7,
  dissolveDur: 1.6,
  gravity: 1.4,
  driftSpeed: 0.9,
  shimmer: 0.035,
  brightness: 0.8,
  sizeFactor: 1.35,
  burstSpeed: [5, 11],
  twinkle: 0.28,
  colorJitter: 0.16,
  sizeJitter: 0.12,
  falloff: 1.7,
  coreGain: 0.32,
  coreAdd: 0.025,
};
const TEXT_SHELL_A = { launchDur: 0.78, shellColor: '#ffe0a0', boomPower: 0.95, shape: TEXT_SHAPE, light: false, smoke: false };
const TEXT_SHELL_B = { launchDur: 0.78, shellColor: '#ffd9b0', boomPower: 0.95, shape: TEXT_SHAPE, light: false, smoke: false };

const COUNTDOWN_SHAPE = {
  ...TEXT_SHAPE,
  convergeStart: 0.14,
  convergeDur: 0.58,
  holdEnd: 1.02,
  dissolveDur: 0.45,
  gravity: 1.6,
  driftSpeed: 0.8,
  burstSpeed: [4, 9.5],
};
const COUNTDOWN_SHELL = { launchDur: 0.74, shellColor: '#ffe3a8', boomPower: 0.85, shape: COUNTDOWN_SHAPE, light: false, smoke: false };

const SHEEP_SHAPE = {
  convergeStart: 0.14,
  convergeDur: 0.7,
  holdEnd: 4.5,
  dissolveDur: 1.5,
  gravity: 1.6,
  driftSpeed: 0.9,
  shimmer: 0.035,
  brightness: 0.82,
  sizeFactor: 1.9,
  burstSpeed: [4, 9.5],
};
const SHEEP_SHELL = { launchDur: 0.68, shellColor: '#ffd9e8', boomPower: 0.62, shape: SHEEP_SHAPE };

// ---------- 演出时间轴 ----------
let events = [];
let eventIdx = 0;
let showT = 0;
let showAnchored = false;
let showRunning = false;
let sheepList = [];
let beatPlan = [];
let beatNext = 0;

const introEl = document.getElementById('intro');
const startBtn = document.getElementById('startBtn');
const recordAskEl = document.getElementById('recordAsk');
const recordYesBtn = document.getElementById('recordYes');
const recordNoBtn = document.getElementById('recordNo');
const qualityBtns = Array.from(document.querySelectorAll('.quality-opt'));
let recordQuality = 'hd';
const replayBtn = document.getElementById('replayBtn');
const toastEl = document.getElementById('toast');
// left/top 对应 style.css 里 .photo-card.left（29.5% / 39%）与 .right（70.5% / 41%），合成画布用它复刻 DOM 卡片位置
const photoCards = [
  { el: document.getElementById('photoCard0'), img: document.getElementById('photoImg0'), tilt: -5, left: 0.295, top: 0.39, state: null, vis: null },
  { el: document.getElementById('photoCard1'), img: document.getElementById('photoImg1'), tilt: 5, left: 0.705, top: 0.41, state: null, vis: null },
];
let toastTimer = 0;

function showToast(text, ms = 4500) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

const recorder = new CanvasRecorder({
  onSaved: (name) => showToast(`录屏已保存：${name}`, 5600),
  onFail: (text) => showToast(text, 4800),
  onEnd: () => restoreStage(),
});

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const v3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);
const pickPalette = () => AMBIENT_PALETTE[(Math.random() * AMBIENT_PALETTE.length) | 0];

// ---------- 终章照片卡片（真实图片 + 圆角金边，DOM 叠加在画布上；每屏左右两张、带倾斜） ----------
function showPhotoCard(i, item) {
  const c = photoCards[i];
  c.img.src = item.url;
  c.el.style.visibility = 'visible';
  c.state = { phase: 'in', age: 0 };
}

function hidePhotoCards() {
  for (const c of photoCards) {
    if (c.state && c.state.phase !== 'out') c.state = { phase: 'out', age: 0 };
  }
}

function resetPhotoCards() {
  for (const c of photoCards) {
    c.state = null;
    c.vis = null;
    c.el.style.visibility = 'hidden';
    c.el.style.opacity = '0';
  }
}

function updatePhotoCards(dt) {
  for (const c of photoCards) {
    const st = c.state;
    if (!st) continue;
    st.age += dt;
    let opacity = 1;
    let scale = 1;
    if (st.phase === 'in') {
      const k = Math.min(1, st.age / 0.5);
      const e = 1 - Math.pow(1 - k, 3);
      opacity = e;
      scale = 1.05 - 0.05 * e;
      if (k >= 1) {
        st.phase = 'hold';
        st.age = 0;
      }
    } else if (st.phase === 'out') {
      const k = Math.min(1, st.age / 0.6);
      const e = k * k * (3 - 2 * k);
      opacity = 1 - e;
      scale = 1 + 0.03 * e;
      if (k >= 1) {
        c.state = null;
        c.vis = null;
        c.el.style.visibility = 'hidden';
        c.el.style.opacity = '0';
        continue;
      }
    }
    c.vis = { opacity, scale };
    c.el.style.opacity = opacity.toFixed(3);
    c.el.style.transform = `translate(-50%, -50%) rotate(${c.tilt}deg) scale(${scale.toFixed(4)})`;
  }
}

// 按 beats.json 生成节拍烟花排程：每拍都打、强拍每 4 拍加大；发射提前 launchDur 秒，让炸开时刻落在拍点上
function buildBeatPlan(showEnd, closingAt) {
  const plan = [];
  if (!BEAT_FIREWORKS.enabled) return plan;
  const { strong, normal, closingAvoidBefore, closingAvoidAfter, endMargin } = BEAT_FIREWORKS;
  const avoidFrom = closingAt - closingAvoidBefore;
  const avoidTo = closingAt + closingAvoidAfter;
  const randIn = ([a, b]) => a + Math.random() * (b - a);
  let strongIdx = 0;
  beats.beats_sec.forEach((time, i) => {
    if (time > showEnd - endMargin) return;
    if (time >= avoidFrom && time <= avoidTo) return;
    const isStrong = beats.strong_beats_sec.some((s) => Math.abs(s - time) < 0.02);
    const side = i % 2 === 0 ? -1 : 1;
    let cfg;
    let type;
    let palette;
    if (isStrong) {
      cfg = strong;
      type = strong.types[strongIdx % strong.types.length];
      palette = strong.palettes[strongIdx % strong.palettes.length];
      strongIdx++;
    } else {
      cfg = normal;
      type = normal.types[(Math.random() * normal.types.length) | 0];
      palette = pickPalette();
    }
    plan.push({
      launchAt: time - cfg.launchDur,
      type,
      pos: [side * randIn(cfg.x), randIn(cfg.y), randIn(cfg.z)],
      opts: { palette, launchDur: cfg.launchDur, power: cfg.power, scale: cfg.scale },
    });
  });
  return plan;
}

// 以音频时钟为准发射节拍烟花，避免逐帧累计误差与 BGM 脱节
function updateBeatFireworks() {
  if (beatNext >= beatPlan.length) return;
  const t = audio.bgmTime();
  if (t == null) return;
  while (beatNext < beatPlan.length && beatPlan[beatNext].launchAt <= t) {
    const b = beatPlan[beatNext++];
    fireworks.launchBurstShell(b.type, v3(b.pos), b.opts);
  }
}

function startShow() {
  replayBtn.hidden = true;
  fireworks.clearShapes();
  fireworks.clearSmoke();
  resetPhotoCards();
  fireworks.maxAmbient = 10;
  rockets.clear();
  sheepList = [];
  beatPlan = [];
  beatNext = 0;
  events = [];
  eventIdx = 0;
  showT = 0;
  showRunning = true;
  showAnchored = audio.startBgm();
  const beatMode = BEAT_FIREWORKS.enabled;
  // 节拍烟花接管背景节奏时关掉随机背景烟花，避免节奏被冲散
  fireworks.setAmbientEnabled(!beatMode);
  fireworks.setAmbientInterval(1.1, 2.3);

  const at = (t, fn) => events.push({ t, fn });

  // 低空连发的小烟花（两侧与岸边，多类型/多配色）
  const barrage = (from, to, step) => {
    for (let t = from; t < to; t += step) {
      const jitter = (Math.random() - 0.5) * step * 0.5;
      at(Math.max(from, t + jitter), () => {
        const r = Math.random();
        const side = Math.random() < 0.5 ? -1 : 1;
        const pal = pickPalette();
        if (r < 0.32) {
          const p = [(Math.random() * 2 - 1) * 84, 2 + Math.random() * 3, -92 - Math.random() * 20];
          fireworks.launchBurstShell('fountain', v3(p), { palette: pal, launchDur: 0.42, power: 0.55 });
        } else if (r < 0.7) {
          const p = [side * (28 + Math.random() * 44), 12 + Math.random() * 16, -74 - Math.random() * 22];
          fireworks.launchBurstShell('peony', v3(p), { palette: pal, launchDur: 0.62, power: 0.7 });
        } else {
          const p = [side * (28 + Math.random() * 44), 14 + Math.random() * 18, -76 - Math.random() * 22];
          fireworks.launchBurstShell('glitter', v3(p), { palette: pal, launchDur: 0.6, power: 0.64 });
        }
      });
    }
  };

  // 0. 人群倒计时人声 BGM：到点整段播放，倒计时数字与“新年快乐”烟花按其人声节点发射
  at(CROWD_BGM.startAt, () => audio.startCrowd());

  // 0.1 氛围开场：倒计时两侧的烟花（错开数字起爆时刻，免得盖住人群喊数）
  const [c3, c2] = TIMELINE.countdownLaunches;
  at(0.05, () => fireworks.launchBurstShell('peony', v3([-42, 24, -74]), { palette: 'pink', launchDur: 0.62, power: 0.72 }));
  at(c3 + 0.9, () => fireworks.launchBurstShell('willow', v3([-36, 32, -80]), { palette: 'gold', launchDur: 0.78, power: 0.78 }));
  at(c2 + 0.88, () => fireworks.launchBurstShell('glitter', v3([42, 28, -78]), { palette: 'blue', launchDur: 0.72, power: 0.68 }));

  // 1. 倒计时 3 → 2 → 1（起爆对齐人群喊声，图案在喊声最响时成形）
  ['3', '2', '1'].forEach((d, i) => {
    at(TIMELINE.countdownLaunches[i], () => {
      fireworks.launchShapeShell(patterns[d], v3(POS.digit), COUNTDOWN_SHELL);
    });
  });

  // 2. “2027” / “新年快乐” 两行（成形落在人群喊出“新年快乐”前后） + 全程低空连发、两侧大烟花陪衬
  const L1 = TIMELINE.line1Launch;
  at(L1 - 0.15, () => fireworks.setAmbientInterval(0.9, 1.9));
  at(L1, () => fireworks.launchShapeShell(patterns.line1, v3(POS.line1), TEXT_SHELL_A));
  at(TIMELINE.line2Launch, () => fireworks.launchShapeShell(patterns.line2, v3(POS.line2), TEXT_SHELL_B));
  if (!beatMode) {
    at(L1 + 0.5, () => fireworks.launchBurstShell('dahlia', v3([44, 30, -78]), { palette: 'violet', launchDur: 0.82, power: 0.86 }));
    at(L1 + 1.6, () => fireworks.launchBurstShell('peony', v3([-46, 26, -74]), { palette: 'pink', launchDur: 0.82, power: 0.82 }));
    at(L1 + 2.7, () => fireworks.launchBurstShell('glitter', v3([48, 34, -84]), { palette: 'blue', launchDur: 0.82, power: 0.72 }));
    at(L1 + 3.85, () => fireworks.launchBurstShell('dahlia', v3([-40, 32, -82]), { palette: 'gold', launchDur: 0.82, power: 0.86 }));
    barrage(L1 + 0.3, L1 + 4.8, 0.55);
  }

  // 3. 三只蹦跳小羊（各自配色 / 大小）+ 两侧烟花；在人声欢呼收尾时升起、人声落定后成形
  const S0 = TIMELINE.sheepLaunches[0];
  at(S0 - 0.15, () => fireworks.setAmbientInterval(0.85, 1.8));
  SHEEP.variants.forEach((v, i) => {
    at(TIMELINE.sheepLaunches[i], () => {
      fireworks.launchShapeShell(sheepPatterns[i], v3(v.pos), {
        ...SHEEP_SHELL,
        shape: { ...SHEEP_SHAPE, seed: 3000 + i * 97 },
        onSpawn: (fw) => sheepList.push({ fw, phase: SHEEP.phases[i] }),
      });
    });
  });
  if (!beatMode) {
    at(S0 + 0.85, () => fireworks.launchBurstShell('peony', v3([44, 26, -78]), { palette: 'pink', launchDur: 0.82, power: 0.8 }));
    at(S0 + 2.05, () => fireworks.launchBurstShell('glitter', v3([-46, 32, -82]), { palette: 'blue', launchDur: 0.82, power: 0.7 }));
    at(S0 + 3.45, () => fireworks.launchBurstShell('cascade', v3([42, 30, -76]), { palette: 'purple', launchDur: 0.82, power: 0.86 }));
    at(S0 + 4.65, () => fireworks.launchBurstShell('willow', v3([-36, 34, -80]), { palette: 'gold', launchDur: 0.82, power: 0.85 }));
    barrage(S0 + 0.3, S0 + 4.9, 0.6);
  }

  // 4. 终章引子：金色慧星从海平线升起，在最高处炸开大花
  at(TIMELINE.cometLaunch, () => {
    fireworks.launchComet(v3([0, 43, -74]), { dur: 1.95, palette: 'gold', type: 'grand', power: 1.2 });
  });

  // 5. 终章：照片每屏左右两张并排（带倾斜），左右轮流发射、逐屏轮换展示
  const F = TIMELINE.finaleLaunch;
  const orderedPhotos = photoImages.filter(Boolean);
  const picks = FINALE_PHOTO_ORDER === 'random' ? shuffle(orderedPhotos) : orderedPhotos;
  const want = FINALE_PHOTO_COUNT > 0 ? Math.min(FINALE_PHOTO_COUNT, picks.length) : picks.length;
  const count = Math.min(want, picks.length);
  const rounds = Math.ceil(count / 2);
  let lastLaunch = F;

  if (count > 0) {
    at(F, () => fireworks.setAmbientInterval(1.35, 2.5));
    const sideShells = [
      ['cascade', 'purple'],
      ['peony', 'pink'],
      ['willow', 'gold'],
      ['dahlia', 'white'],
      ['glitter', 'blue'],
      ['dahlia', 'violet'],
      ['peony', 'magenta'],
      ['cascade', 'violet'],
    ];
    for (let r = 0; r < rounds; r++) {
      const roundT = F + r * TIMELINE.finaleStagger;
      lastLaunch = roundT;
      for (let k = 0; k < 2; k++) {
        const item = picks[r * 2 + k];
        if (!item) break;
        const slot = PHOTO_SLOTS[k];
        const launchT = roundT + k * PHOTO_REVEAL.sideDelay;
        // 左右两张轮流发射：火箭升到相框位置炸开金色大花，随后照片卡片淡入
        at(launchT, () =>
          fireworks.launchBurstShell(PHOTO_REVEAL.type, v3(slot.pos), {
            palette: PHOTO_REVEAL.palette,
            launchDur: PHOTO_REVEAL.launchDur,
            power: PHOTO_REVEAL.power,
          }),
        );
        at(launchT + PHOTO_REVEAL.launchDur, () => showPhotoCard(k, item));
      }
      if (r < rounds - 1) at(roundT + TIMELINE.finaleStagger, () => hidePhotoCards());
      if (!beatMode) {
        const [typeA, palA] = sideShells[r % sideShells.length];
        const [typeB, palB] = sideShells[(r + 3) % sideShells.length];
        const side = r % 2 === 0 ? -1 : 1;
        at(roundT + 1.55, () =>
          fireworks.launchBurstShell(
            typeA,
            v3([side * (42 + (r % 3) * 3), 27 + (r % 4) * 2.5, -80 - (r % 2) * 5]),
            { palette: palA, launchDur: 0.84, power: 0.84 },
          ),
        );
        at(roundT + 2.75, () =>
          fireworks.launchBurstShell(
            typeB,
            v3([-side * (40 + ((r + 1) % 3) * 3), 31 + ((r + 2) % 3) * 2.5, -84 - (r % 2) * 3]),
            { palette: palB, launchDur: 0.84, power: 0.76 },
          ),
        );
      }
    }
  } else {
    at(TIMELINE.finaleLaunch, () => showToast('未在 public/photos 找到照片，终章用大烟花代替'));
    const fallback = [
      [-15, 20, -11],
      [0, 22.5, -14],
      [15, 17, -5],
    ];
    fallback.forEach((p, i) => {
      at(TIMELINE.finaleLaunch + 0.55 + i * 0.3, () => fireworks.launchGrandShell(v3(p)));
    });
  }

  // 6. 收尾齐放（在最后一张照片之后）
  const C = lastLaunch + TIMELINE.finaleClosingDelay;
  beatPlan = buildBeatPlan(lastLaunch + TIMELINE.finaleReplayDelay, C);
  beatNext = 0;
  at(C - 0.6, () => hidePhotoCards());
  at(C, () => fireworks.launchBurstShell('grand', v3([0, 40, -76]), { palette: 'white', launchDur: 0.9, power: 1.3 }));
  at(C + 0.25, () => fireworks.launchBurstShell('dahlia', v3([-40, 30, -78]), { palette: 'pink', launchDur: 0.86, power: 1.0 }));
  at(C + 0.4, () => fireworks.launchBurstShell('cascade', v3([40, 30, -78]), { palette: 'purple', launchDur: 0.86, power: 1.0 }));
  at(C + 0.65, () => fireworks.launchBurstShell('willow', v3([-46, 34, -84]), { palette: 'gold', launchDur: 0.88, power: 1.0 }));
  at(C + 0.82, () => fireworks.launchBurstShell('glitter', v3([44, 35, -82]), { palette: 'blue', launchDur: 0.84, power: 0.9 }));
  at(C + 1.05, () => fireworks.launchBurstShell('glitter', v3([0, 27, -70]), { palette: 'pink', launchDur: 0.82, power: 0.9 }));
  at(C + 1.3, () => fireworks.launchBurstShell('peony', v3([-24, 38, -86]), { palette: 'gold', launchDur: 0.86, power: 0.92 }));
  at(C + 1.45, () => fireworks.launchBurstShell('dahlia', v3([26, 38, -86]), { palette: 'violet', launchDur: 0.86, power: 0.96 }));

  at(C - 0.35, () => {
    fireworks.maxAmbient = 12;
    fireworks.setAmbientInterval(0.55, 1.25);
  });
  at(lastLaunch + TIMELINE.finaleReplayDelay, () => {
    replayBtn.hidden = false;
    recorder.stop();
    audio.fadeOutBgm(BGM.fadeOut);
    if (beatMode) {
      fireworks.setAmbientEnabled(true);
      fireworks.maxAmbient = 6;
      fireworks.setAmbientInterval(1.2, 2.6);
    }
  });

  events.sort((a, b) => a.t - b.t);
}

async function beginShow() {
  introEl.classList.add('hidden');
  recordAskEl.classList.add('hidden');
  await audio.unlock();
  await audioReady;
  startShow();
}

startBtn.addEventListener('click', () => {
  if (CanvasRecorder.supported()) recordAskEl.classList.remove('hidden');
  else beginShow();
});

recordNoBtn.addEventListener('click', () => {
  beginShow();
});

qualityBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    recordQuality = btn.dataset.quality || 'hd';
    qualityBtns.forEach((b) => {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  });
});

recordYesBtn.addEventListener('click', async () => {
  recordYesBtn.disabled = true;
  recordNoBtn.disabled = true;
  const prof = RECORD_PROFILES[recordQuality] || RECORD_PROFILES.hd;

  // 全屏必须在点击手势内同步发起（隐藏鼠标天然成立：画布流本来就不含鼠标）；
  // 先锁住录制舞台，全屏切换引发的 resize 不会改动舞台尺寸
  recording = true;
  let fsReq = null;
  try {
    fsReq = document.documentElement.requestFullscreen ? document.documentElement.requestFullscreen() : null;
  } catch {
    fsReq = null;
  }
  applyRecordingStage(prof);
  if (fsReq) {
    try {
      await fsReq;
    } catch {
      /* 全屏不可用（如无头/被拒绝）时按当前窗口尺寸继续录制 */
    }
  }
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

  document.documentElement.classList.add('recording');
  recordCss = { w: window.innerWidth || prof.width, h: window.innerHeight || prof.height };
  if (!compositor || compositor.width !== prof.width || compositor.height !== prof.height) {
    compositor = new StageCompositor(prof.width, prof.height);
  }
  audioMix = audio.createRecordingStream();
  const ok = recorder.start(compositor.canvas, audioMix, prof);

  if (!ok) restoreStage();
  recordYesBtn.disabled = false;
  recordNoBtn.disabled = false;
  beginShow();
  if (!ok) showToast('未能开启录屏，直接开始播放', 4200);
});

replayBtn.addEventListener('click', () => {
  startShow();
});

// ---------- 主循环 ----------
const clock = { last: performance.now(), time: 0 };

function frame(now) {
  const dt = Math.min(Math.max((now - clock.last) / 1000, 0), 0.05);
  clock.last = now;
  clock.time += dt;

  if (showRunning) {
    // BGM 播放时用音频时钟对齐演出时间轴（丢帧/卡顿后也能追平，图案与拍点不脱节）；无 BGM 时退回逐帧累计
    if (showAnchored) {
      const bt = audio.bgmTime();
      if (bt == null) showAnchored = false;
      else showT = Math.max(showT, bt);
    }
    if (!showAnchored) showT += dt;
    while (eventIdx < events.length && events[eventIdx].t <= showT) {
      events[eventIdx].fn();
      eventIdx++;
    }
    updateBeatFireworks();
    if (eventIdx >= events.length) showRunning = false;
  }

  rockets.update(dt);
  fireworks.update(dt);
  world.update(clock.time, dt);
  updatePhotoCards(dt);

  // 小羊蹦跳：起跳拉伸、落地压扁
  for (const s of sheepList) {
    if (!s.fw.alive) continue;
    const t = s.fw.time;
    const b = Math.abs(Math.sin(SHEEP.omega * t + s.phase));
    s.fw.uniforms.uBounce.value = b * SHEEP.bounceAmp;
    const sy = 0.88 + 0.17 * b;
    s.fw.uniforms.uScale.value.set(1 + (1 - sy) * 0.75, sy, 1);
  }

  composer.render();
  if (recording && compositor) compositor.draw(renderer.domElement, photoCards, recordCss.w, recordCss.h);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
