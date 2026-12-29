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
import { makeTextPattern, makeSheepPattern } from './patterns.js';
import {
  LAYOUTS,
  PHOTO_CARD_STYLE,
  TIMELINE,
  FINALE_SCHEDULE,
  MEDIA_LIMITS,
  FINALE_PHOTO_COUNT,
  FINALE_PHOTO_ORDER,
  PHOTO_REVEAL,
  CROWD_BGM,
  BGM,
  RECORD_FADE,
  ROTATE_HINT,
  TEXT_COLOR_THEMES,
} from './config.js';
import builtinBeats from './beats.json';
import {
  loadPhotos,
  savePhoto,
  deletePhoto,
  clearPhotos,
  loadPhotoOrder,
  savePhotoOrder,
  clearPhotoOrder,
  processPhotoFile,
  loadCustomMusic,
  saveCustomMusic,
  clearCustomMusic,
  loadBgmVolume,
  saveBgmVolume,
  parseBeatsJson,
  mediaErrorMessage,
} from './mediaStore.js';

// ---------- 横竖屏布局状态 / 舞台 ----------
const stageEl = document.getElementById('stage');
const initialPortrait = window.innerHeight > window.innerWidth;
let layoutKey = initialPortrait ? 'portrait' : 'landscape';
let layout = LAYOUTS[layoutKey];
let patterns = {};
let sheepPatterns = [];
let themePatterns = [];
let themeSheepPatterns = [];
let currentTheme = null;
let themeIndex = -1;
const DPR_CAP = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 1.5 : 2;

for (const [name, value] of Object.entries({
  '--card-pad': PHOTO_CARD_STYLE.pad,
  '--card-radius-outer': PHOTO_CARD_STYLE.radiusOuter,
  '--card-radius-inner': PHOTO_CARD_STYLE.radiusInner,
  '--card-shadow-glow': PHOTO_CARD_STYLE.shadowGlow,
  '--card-shadow-wide': PHOTO_CARD_STYLE.shadowWide,
  '--card-shadow-dark': PHOTO_CARD_STYLE.shadowDark,
  '--card-shadow-offset': PHOTO_CARD_STYLE.shadowOffset,
})) {
  stageEl.style.setProperty(name, String(value));
}

// ---------- 渲染器 / 相机 / 后期 ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false); // 不写内联宽高，让 canvas 始终跟随舞台的 100% 尺寸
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
let recordMode = 'landscape'; // 当前录制方向：landscape | portrait | rotated
let recordHint = null; // 旋转横屏引导播放状态
let recordCss = { w: 1920, h: 1080 };
let compositor = null;
let audioMix = null;
let activeRecordMeta = null;
let stageBox = { w: window.innerWidth, h: window.innerHeight };
const RECORD_ABORTED = Symbol('record-aborted');
let recordSetupInterrupted = false;
let recordInterruptToastPending = false;
let audioPausedByHide = false;
let visibilityAudioTask = Promise.resolve();

function trackEvent(name, data) {
  const umami = window.umami;
  if (!umami || typeof umami.track !== 'function') return;
  try {
    if (data) umami.track(name, data);
    else umami.track(name);
  } catch {
    /* ignore */
  }
}

// 固定比例舞台（横屏 16:9 / 竖屏 9:16）在视口内等比缩放居中；同时刷新照片卡片 CSS 用的尺寸变量
function layoutStageBox() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const aspect = layout.stageAspect;
  let w;
  let h;
  if (vw / vh > aspect) {
    h = vh;
    w = vh * aspect;
  } else {
    w = vw;
    h = vw / aspect;
  }
  stageEl.style.width = `${w}px`;
  stageEl.style.height = `${h}px`;
  stageEl.style.setProperty('--sw', `${w}px`);
  stageEl.style.setProperty('--sh', `${h}px`);
  stageEl.style.setProperty('--sm', `${Math.min(w, h)}px`);
  stageBox = { w, h };
  return stageBox;
}

function updateViewport() {
  const box = layoutStageBox();
  const pr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
  renderer.setPixelRatio(pr);
  renderer.setSize(box.w, box.h, false);
  composer.setPixelRatio(pr);
  composer.setSize(box.w, box.h);
  camera.aspect = layout.stageAspect;
  camera.updateProjectionMatrix();
  fireworks.setViewport(renderer.domElement.height, TAN_HALF_FOV);
  rockets.setViewport(renderer.domElement.height, TAN_HALF_FOV);
  refreshPhotoCardSizes();
}

// 画布流录制期间：3D 舞台按 prof.renderScale 倍渲染（横屏 1080p 与旋转横屏 1080p 为 2x 超采样，竖屏档为原生渲染），
// 编码分辨率固定为档位输出尺寸，CSS 仍铺满舞台；全屏切换 / 窗口 resize 不会改动舞台像素尺寸
function applyRecordingStage(prof) {
  // 旋转横屏的输出画布是竖屏 9:16，但 3D 舞台本身按横屏 16:9 渲染后再旋转写入
  const baseW = prof.rotated ? prof.height : prof.width;
  const baseH = prof.rotated ? prof.width : prof.height;
  const rw = baseW * prof.renderScale;
  const rh = baseH * prof.renderScale;
  renderer.setPixelRatio(1);
  renderer.setSize(rw, rh, false);
  // 画布 CSS 铺满舞台（全屏后视口尺寸可能与窗口不同，不能沿用像素内联宽高）
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  composer.setPixelRatio(1);
  composer.setSize(rw, rh);
  camera.aspect = baseW / baseH;
  camera.updateProjectionMatrix();
  fireworks.setViewport(rh, TAN_HALF_FOV);
  rockets.setViewport(rh, TAN_HALF_FOV);
}

function restoreStage() {
  recording = false;
  recordMode = 'landscape';
  recordFade = null;
  clearRecordHint();
  audio.setSfxMuted(false);
  if (compositor) compositor.clearFade();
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
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
  composer.setPixelRatio(renderer.getPixelRatio());
  if (showRunning) updateViewport();
  else syncOrientation();
}

// ---------- 预生成文字 / 小羊粒子图案（随横竖屏布局重建；文字与小羊按配色主题惰性缓存） ----------
function buildTextPatterns(theme) {
  const ts = layout.textStyle;
  const fontStack = ts.fontStack;
  return {
    3: makeTextPattern('3', { ...ts.countdown, colors: [theme.countdown[0]], fontStack }),
    2: makeTextPattern('2', { ...ts.countdown, colors: [theme.countdown[1]], fontStack }),
    1: makeTextPattern('1', { ...ts.countdown, colors: [theme.countdown[2]], fontStack }),
    line1: makeTextPattern('2027', { ...ts.line1, colors: theme.line1, fontStack }),
    line2: makeTextPattern('新年快乐', { ...ts.line2, colors: theme.line2, fontStack }),
    thanks1: makeTextPattern('2027', { ...ts.line1, colors: theme.thanks[0], fontStack }),
    thanks2: makeTextPattern('皆得所愿', { ...ts.line2, colors: theme.thanks[1], fontStack }),
  };
}

function buildSheepPatterns(theme) {
  return layout.sheep.variants.map((v, i) =>
    makeSheepPattern({ ...layout.sheep.pattern, ...v, colors: theme.sheep?.[i] ?? v.colors }),
  );
}

function buildPatterns() {
  themePatterns = TEXT_COLOR_THEMES.map(() => null);
  themeSheepPatterns = TEXT_COLOR_THEMES.map(() => null);
  sheepPatterns = layout.sheep.variants.map((v) => makeSheepPattern({ ...layout.sheep.pattern, ...v }));
}

function pickThemePatterns() {
  const n = TEXT_COLOR_THEMES.length;
  if (!n) return;
  let idx;
  if (n > 1 && themeIndex >= 0) {
    idx = (themeIndex + 1 + Math.floor(Math.random() * (n - 1))) % n;
  } else {
    idx = Math.floor(Math.random() * n);
  }
  themeIndex = idx;
  currentTheme = TEXT_COLOR_THEMES[idx];
  if (!themePatterns[idx]) themePatterns[idx] = buildTextPatterns(currentTheme);
  if (!themeSheepPatterns[idx]) themeSheepPatterns[idx] = buildSheepPatterns(currentTheme);
  patterns = themePatterns[idx];
  sheepPatterns = themeSheepPatterns[idx];
}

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
const THANKS_SHELL = {
  launchDur: 0.78,
  shellColor: '#ffe3b0',
  boomPower: 0.95,
  shape: { ...TEXT_SHAPE, holdEnd: 3.0 },
  light: false,
  smoke: false,
};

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
let recordFade = null;

const introEl = document.getElementById('intro');
const startBtn = document.getElementById('startBtn');
const startHintEl = document.getElementById('startHint');
const introMediaStatusEl = document.getElementById('introMediaStatus');
const openMediaBtn = document.getElementById('openMediaBtn');
const recordAskEl = document.getElementById('recordAsk');
const recordCloseBtn = document.getElementById('recordCloseBtn');
const recordYesBtn = document.getElementById('recordYes');
const recordNoBtn = document.getElementById('recordNo');
// 4K 档位需通过链接参数 ?rec4k=1 开启，未带参数时不显示
const qualityGroupEl = document.querySelector('.record-quality');
const quality4kBtn = qualityGroupEl ? qualityGroupEl.querySelector('.quality-opt[data-quality="4k"]') : null;
if (quality4kBtn) {
  if (new URLSearchParams(window.location.search).get('rec4k') === '1') {
    quality4kBtn.hidden = false;
    qualityGroupEl.classList.add('has-4k');
  } else {
    quality4kBtn.remove();
  }
}
const qualityBtns = Array.from(document.querySelectorAll('.quality-opt'));
const orientationBtns = Array.from(document.querySelectorAll('.orientation-opt'));
const rotateHintVideoEl = document.getElementById('rotateHintVideo');
let hintReadyPromise = null;
let recordQuality = 'hd';
let recordOrientation = layoutKey;
let recordOrientationTouched = false;
let recordAskReturnFocus = startBtn;
let recordStarting = false;
const replayActionsEl = document.getElementById('replayActions');
const replayBtn = document.getElementById('replayBtn');
const replayMediaBtn = document.getElementById('replayMediaBtn');
const toastEl = document.getElementById('toast');

const mediaModalEl = document.getElementById('mediaModal');
const closeMediaBtn = document.getElementById('closeMediaBtn');
const addPhotosBtn = document.getElementById('addPhotosBtn');
const clearPhotosBtn = document.getElementById('clearPhotosBtn');
const photoInput = document.getElementById('photoInput');
const photoGridEl = document.getElementById('photoGrid');
const photoCountEl = document.getElementById('photoCount');
const photoEmptyEl = document.getElementById('photoEmpty');
const photoWarningEl = document.getElementById('photoWarning');
const uploadBgmBtn = document.getElementById('uploadBgmBtn');
const uploadBeatsBtn = document.getElementById('uploadBeatsBtn');
const resetMusicBtn = document.getElementById('resetMusicBtn');
const bgmInput = document.getElementById('bgmInput');
const beatsInput = document.getElementById('beatsInput');
const musicStatusEl = document.getElementById('musicStatus');
const musicPendingEl = document.getElementById('musicPending');
const bgmVolumeRow = document.getElementById('bgmVolumeRow');
const bgmVolumeSlider = document.getElementById('bgmVolumeSlider');
const bgmVolumeValue = document.getElementById('bgmVolumeValue');
const mediaCardEl = mediaModalEl.querySelector('.media-card');
const beatsHelpBtn = document.getElementById('beatsHelpBtn');
const beatsHelpPopover = document.getElementById('beatsHelpPopover');
const beatsHelpBackdrop = document.getElementById('beatsHelpBackdrop');
const beatsHelpCloseBtn = document.getElementById('beatsHelpCloseBtn');
const beatsPromptTextEl = document.getElementById('beatsPromptText');
const copyBeatsPromptBtn = document.getElementById('copyBeatsPromptBtn');
const copyBeatsPromptStatusEl = document.getElementById('copyBeatsPromptStatus');

// 用户上传的照片与音乐（本地 IndexedDB，不经过服务器）
const photoItems = [];
let photoBusy = false;
let photoDrag = null;
let musicBusy = false;
let mediaReady = false;
let mediaInit = null;
let customMusic = null; // { bgmName, beatsName, beatsBuiltin, size, duration, beats, blob, buffer }
let customBgmVolume = 1; // 自定义 BGM 音量倍数：1 = 100%，最高 MEDIA_LIMITS.maxBgmVolumeScale
let bgmVolumeSaveTimer = 0;
let bgmVolumeSaveToken = 0;
let pendingBgm = null; // { name, size, blob, duration, buffer }
let pendingBeats = null; // { name, text, preview }
let activeBeats = builtinBeats;
let photoWarningTimer = 0;
const PHOTO_DRAG_THRESHOLD = 5;
const PHOTO_DRAG_EDGE = 46;
const PHOTO_DRAG_MAX_SPEED = 16;

const BEATS_AI_PROMPT = `你是一名音频节拍分析助手。请分析我上传的音频，提取节拍信息，并只输出一个合法的 JSON 对象，不要输出解释文字、Markdown 代码块符号或多余字段。

输出字段：
- bpm：数字，估算的每分钟节拍数
- duration_sec：数字，音频总时长（秒）
- beats_sec：数字数组，所有主要节拍的时间点（秒），从音频开头 0 秒开始计时，严格升序，不能超过音频总时长，数量控制在 1~2000 个
- strong_beats_sec：数字数组，强拍/重拍的时间点，必须是 beats_sec 中出现过的值；无法判断时输出空数组 []

要求：
1. 时间单位统一为秒，可保留 2~3 位小数。
2. 请尽量完整地给出整段音频的拍点，不要只给前几秒；如果无法精确检测，请根据节奏和 BPM 估算等间隔拍点。
3. 输出必须能被 JSON.parse 直接解析，不要添加注释、Markdown 或额外说明。
4. 严格按以下格式输出：
{"bpm":120,"duration_sec":60,"beats_sec":[0.5,1.0,1.5,2.0],"strong_beats_sec":[0.5,2.5]}`;

let beatsHelpOpen = false;
let beatsHelpPinned = false;
let beatsHelpHoverTimer = 0;
let beatsHelpCloseTimer = 0;
let beatsHelpClosedAt = -Infinity;
let beatsCopyStatusTimer = 0;

beatsPromptTextEl.textContent = BEATS_AI_PROMPT;

// 照片卡片位置/倾斜由当前横竖屏布局写入（setCardPlacement），合成画布用同一组 left/top/tilt 复刻 DOM 卡片
const photoCards = [
  { el: document.getElementById('photoCard0'), img: document.getElementById('photoImg0'), tilt: -5, left: 0.295, top: 0.39, state: null, vis: null, item: null, metrics: null },
  { el: document.getElementById('photoCard1'), img: document.getElementById('photoImg1'), tilt: 5, left: 0.705, top: 0.41, state: null, vis: null, item: null, metrics: null },
];
let toastTimer = 0;

const QUALITY_TEXT = {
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

const QUALITY_PROFILE_KEYS = {
  landscape: { hd: 'hd', qhd: 'qhd', '4k': 'uhd' },
  portrait: { hd: 'portraitHd', qhd: 'portraitQhd', '4k': 'portraitUhd' },
  rotated: { hd: 'rotatedHd', qhd: 'rotatedQhd', '4k': 'rotatedUhd' },
};

function setCardPlacement(card, spec) {
  card.left = spec.left;
  card.top = spec.top;
  card.tilt = spec.tilt;
  card.el.style.left = `${spec.left * 100}%`;
  card.el.style.top = `${spec.top * 100}%`;
  card.el.style.setProperty('--tilt', `${spec.tilt}deg`);
}

function updateQualityLabels() {
  const texts = QUALITY_TEXT[recordOrientation] || QUALITY_TEXT[layoutKey];
  for (const btn of qualityBtns) {
    const text = texts[btn.dataset.quality];
    if (!text) continue;
    btn.querySelector('.q-name').textContent = text[0];
    btn.querySelector('.q-meta').textContent = text[1];
  }
}

function updateOrientationUI() {
  for (const btn of orientationBtns) {
    const on = btn.dataset.orientation === recordOrientation;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-checked', on ? 'true' : 'false');
  }
}

// ---------- 旋转横屏开头引导视频（public/videos/rotate90.mp4） ----------
function ensureRotateHintLoaded() {
  if (!rotateHintVideoEl) return Promise.resolve(false);
  if (hintReadyPromise) return hintReadyPromise;
  hintReadyPromise = new Promise((resolve) => {
    const v = rotateHintVideoEl;
    let settled = false;
    let timer = 0;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      v.removeEventListener('loadeddata', onReady);
      v.removeEventListener('canplay', onReady);
      v.removeEventListener('error', onFail);
      resolve(ok);
    };
    const onReady = () => finish(true);
    const onFail = () => finish(false);
    timer = setTimeout(() => finish(v.readyState >= 2 && v.videoWidth > 0), ROTATE_HINT.readyTimeout);
    v.addEventListener('loadeddata', onReady);
    v.addEventListener('canplay', onReady);
    v.addEventListener('error', onFail);
    v.muted = true;
    v.playsInline = true;
    if (!v.getAttribute('src')) v.src = ROTATE_HINT.src;
    if (v.readyState >= 2 && v.videoWidth > 0) finish(true);
    else if (v.error) finish(false);
    else {
      try {
        v.load();
      } catch {
        finish(false);
      }
    }
  });
  hintReadyPromise.then((ok) => {
    if (!ok) hintReadyPromise = null;
  });
  return hintReadyPromise;
}

async function prepareRotateHint() {
  let ok = false;
  try {
    ok = await ensureRotateHintLoaded();
  } catch {
    ok = false;
  }
  const v = rotateHintVideoEl;
  if (!ok || !v || v.error || !v.videoWidth) return false;
  try {
    v.pause();
    if (v.currentTime > 0.001) {
      await new Promise((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          v.removeEventListener('seeked', finish);
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, 400);
        v.addEventListener('seeked', finish);
        v.currentTime = 0;
      });
    }
  } catch {
    return false;
  }
  return v.readyState >= 2 && !v.error;
}

function rotateHintDuration() {
  const d = rotateHintVideoEl ? rotateHintVideoEl.duration : 0;
  return Number.isFinite(d) && d > 0.5 ? d : ROTATE_HINT.fallbackDuration;
}

function setRotateHintPreview(alpha) {
  if (!rotateHintVideoEl) return;
  const a = Math.min(1, Math.max(0, alpha));
  rotateHintVideoEl.style.opacity = a <= 0.001 ? '0' : String(a);
}

function clearRecordHint() {
  if (rotateHintVideoEl) {
    try {
      rotateHintVideoEl.pause();
    } catch {
      /* ignore */
    }
    rotateHintVideoEl.style.opacity = '0';
  }
  recordHint = null;
}

function drawRecordScene() {
  if (!compositor) return;
  compositor.draw(renderer.domElement, photoCards, recordCss.w, recordCss.h, layout.photo, recordMode === 'rotated');
}

function applyLayout(key) {
  layoutKey = key;
  layout = LAYOUTS[key];
  if (!recordOrientationTouched) recordOrientation = key;
  document.documentElement.classList.toggle('portrait', key === 'portrait');
  stageEl.style.setProperty('--card-max-w', String(layout.photo.maxW));
  stageEl.style.setProperty('--card-max-h', String(layout.photo.maxH));
  photoCards.forEach((card, i) => setCardPlacement(card, layout.photo.cards[i]));
  buildPatterns();
  fireworks.setHorizontalScale(layout.burstXScale);
  updateOrientationUI();
  updateQualityLabels();
  updateViewport();
}

function syncOrientation() {
  const want = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
  if (want !== layoutKey) applyLayout(want);
  else updateViewport();
}

window.addEventListener('resize', () => {
  if (recording) {
    // 录制期间舞台保持档位方向与像素尺寸，只更新舞台在视口里的显示尺寸
    const box = layoutStageBox();
    recordCss = { w: box.w, h: box.h };
    refreshPhotoCardSizes();
    return;
  }
  if (showRunning) {
    // 演出中锁定横竖屏布局，只调整舞台大小
    updateViewport();
    return;
  }
  syncOrientation();
});
applyLayout(layoutKey);

function showToast(text, ms = 4500) {
  toastEl.textContent = text;
  if (!replayActionsEl.hidden && mediaModalEl.classList.contains('hidden')) {
    const stackTop = replayActionsEl.getBoundingClientRect().top;
    toastEl.style.setProperty('--toast-bottom', `${Math.max(96, Math.round(window.innerHeight - stackTop + 12))}px`);
  } else {
    toastEl.style.removeProperty('--toast-bottom');
  }
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

// ---------- 照片与音乐本地管理（IndexedDB，不上传服务器） ----------
function setPhotoWarning(text) {
  clearTimeout(photoWarningTimer);
  if (!text) {
    photoWarningEl.hidden = true;
    photoWarningEl.textContent = '';
    return;
  }
  photoWarningEl.textContent = text;
  photoWarningEl.hidden = false;
  photoWarningTimer = setTimeout(() => {
    photoWarningEl.hidden = true;
  }, 9000);
}

function updateStartState() {
  const noPhotos = photoItems.length === 0;
  const hasPending = !!(pendingBgm || pendingBeats);
  const busy = photoBusy || musicBusy;
  startBtn.disabled = !mediaReady || busy || noPhotos || hasPending;

  let hint = '建议开启声音 · 自动适配横竖屏';
  let warn = false;
  if (!mediaReady) hint = '正在读取本地照片与音乐…';
  else if (photoBusy) hint = '正在处理照片，请稍候…';
  else if (musicBusy) hint = '正在校验音乐文件，请稍候…';
  else if (noPhotos) {
    hint = '请先上传至少 1 张照片（点下方“照片与音乐设置”）';
    warn = true;
  } else if (pendingBgm && !pendingBeats) {
    hint = 'BGM 尚未启用成功，请在“照片与音乐设置”中重试或恢复内置';
    warn = true;
  } else if (pendingBeats && !pendingBgm) {
    hint = '已选择 beats.json，请再上传对应的 BGM 后才能开始';
    warn = true;
  } else if (hasPending) {
    hint = '自定义音乐尚未启用成功，请在“照片与音乐设置”中重试或恢复内置';
    warn = true;
  }
  startHintEl.textContent = hint;
  startHintEl.classList.toggle('warn', warn);

  const musicLabel = customMusic
    ? `自定义（${customMusic.bgmName.length > 18 ? `${customMusic.bgmName.slice(0, 16)}…` : customMusic.bgmName}）`
    : '内置';
  introMediaStatusEl.textContent = `照片 ${photoItems.length}/${MEDIA_LIMITS.maxPhotos} · 音乐：${musicLabel}`;
  photoCountEl.textContent = `${photoItems.length}/${MEDIA_LIMITS.maxPhotos}`;

  addPhotosBtn.disabled = photoBusy;
  clearPhotosBtn.disabled = photoBusy || noPhotos;
  uploadBgmBtn.disabled = musicBusy;
  uploadBeatsBtn.disabled = musicBusy;
  resetMusicBtn.disabled = musicBusy || (!customMusic && !pendingBgm && !pendingBeats);
}

function updateMusicUI() {
  const info = customMusic ? customMusic.beats : builtinBeats;
  const total = customMusic ? customMusic.duration : audio.bgmDuration() || builtinBeats.duration_sec || 0;
  const name = customMusic ? customMusic.bgmName : '内置音乐';
  const strongCount = Array.isArray(info.strong_beats_sec) ? info.strong_beats_sec.length : 0;
  let status = `当前使用：${name} · ${total.toFixed(1)}s · BPM ${Number(info.bpm || 0).toFixed(1)} · ${info.beats_sec.length} 拍（强拍 ${strongCount}）`;
  if (customMusic) {
    status += customMusic.beatsBuiltin
      ? ' · 节拍：内置（未上传 beats.json）'
      : ` · 节拍文件：${customMusic.beatsName}`;
  }
  if (customMusic && total < 58) status += '（时长偏短，照片较多时轮次会自动加快）';
  musicStatusEl.textContent = status;

  const parts = [];
  if (pendingBgm && pendingBeats) {
    parts.push(
      musicBusy
        ? '正在校验并启用自定义音乐…'
        : '已选择 BGM 与 beats.json，但尚未启用成功；请检查提示后重新上传，或点击“恢复内置”。',
    );
  } else if (pendingBgm) {
    parts.push(`已选择 BGM「${pendingBgm.name}」（${pendingBgm.duration.toFixed(1)}s），但尚未启用成功；请重新上传或点击“恢复内置”。`);
  } else if (pendingBeats) {
    parts.push(`已选择节拍文件「${pendingBeats.name}」（${pendingBeats.preview.beats_sec.length} 拍），请再上传对应的 BGM 才能启用自定义音乐。`);
  }
  if (musicBusy && !(pendingBgm && pendingBeats)) parts.push('正在读取并校验文件…');
  musicPendingEl.hidden = parts.length === 0;
  musicPendingEl.textContent = parts.join(' ');
  updateBgmVolumeUI();
}

function bgmVolumePercent(value = customBgmVolume) {
  return Math.round(Math.min(MEDIA_LIMITS.maxBgmVolumeScale, Math.max(0, value)) * 100);
}

function updateBgmVolumeUI() {
  const pct = bgmVolumePercent();
  bgmVolumeRow.hidden = !customMusic;
  bgmVolumeSlider.disabled = !customMusic || musicBusy;
  bgmVolumeSlider.value = String(pct);
  bgmVolumeValue.textContent = `${pct}%`;
}

function readBgmVolumeFromSlider() {
  const pct = Number(bgmVolumeSlider.value);
  if (!Number.isFinite(pct)) return;
  const maxPct = MEDIA_LIMITS.maxBgmVolumeScale * 100;
  const clampedPct = Math.min(maxPct, Math.max(0, Math.round(pct)));
  customBgmVolume = clampedPct / 100;
  bgmVolumeValue.textContent = `${clampedPct}%`;
  audio.setCustomBgmVolume(customBgmVolume);
}

async function persistBgmVolume() {
  const token = ++bgmVolumeSaveToken;
  try {
    await saveBgmVolume(customBgmVolume);
  } catch (err) {
    if (token === bgmVolumeSaveToken) showToast(`音量已调整，但保存到本地失败：${mediaErrorMessage(err)}`, 4800);
  }
}

function makePhotoItem(record) {
  return { ...record, url: URL.createObjectURL(record.blob), thumbUrl: URL.createObjectURL(record.thumb) };
}

function disposePhotoItem(item) {
  if (!item) return;
  item._preload = null;
  try {
    URL.revokeObjectURL(item.url);
    URL.revokeObjectURL(item.thumbUrl);
  } catch {
    /* ignore */
  }
}

function renderPhotoGrid() {
  photoGridEl.textContent = '';
  photoItems.forEach((item, index) => {
    const cell = document.createElement('div');
    cell.className = 'photo-item';
    cell.dataset.id = item.id;
    cell.title = item.name;
    const img = document.createElement('img');
    img.src = item.thumbUrl;
    img.alt = item.name || '已上传照片';
    img.draggable = false;
    const order = document.createElement('span');
    order.className = 'photo-order';
    order.setAttribute('aria-hidden', 'true');
    order.textContent = String(index + 1);
    const dragHandle = document.createElement('button');
    dragHandle.type = 'button';
    dragHandle.className = 'photo-drag';
    dragHandle.title = '拖动调整出场顺序';
    dragHandle.setAttribute('aria-label', `拖动调整照片顺序，当前第 ${index + 1} 张${item.name ? `：${item.name}` : ''}`);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'photo-del';
    del.dataset.id = item.id;
    del.setAttribute('aria-label', `删除照片 ${item.name || ''}`.trim());
    del.textContent = '×';
    cell.append(img, order, dragHandle, del);
    photoGridEl.appendChild(cell);
  });
  photoEmptyEl.hidden = photoItems.length > 0;
  updateStartState();
}

function photoOrderIds() {
  return photoItems.map((item) => item.id);
}

function applyPhotoOrder(records, ids) {
  if (!Array.isArray(ids) || !ids.length) return records;
  const rank = new Map();
  ids.forEach((id, index) => {
    if (typeof id === 'string' && !rank.has(id)) rank.set(id, index);
  });
  if (!rank.size) return records;
  const ordered = [];
  const rest = [];
  for (const record of records) (rank.has(record.id) ? ordered : rest).push(record);
  ordered.sort((a, b) => rank.get(a.id) - rank.get(b.id));
  return ordered.concat(rest);
}

function reorderPhotoItems(ids) {
  const byId = new Map(photoItems.map((item) => [item.id, item]));
  const next = [];
  for (const id of ids) {
    const item = byId.get(id);
    if (item) {
      next.push(item);
      byId.delete(id);
    }
  }
  for (const item of photoItems) if (byId.has(item.id)) next.push(item);
  photoItems.length = 0;
  photoItems.push(...next);
}

function persistCurrentPhotoOrder() {
  const ids = photoOrderIds();
  return ids.length ? savePhotoOrder(ids) : clearPhotoOrder();
}

function updatePhotoDragPosition(drag) {
  const siblings = Array.from(photoGridEl.children).filter((el) => el !== drag.el);
  let beforeEl = null;
  for (const cell of siblings) {
    const r = cell.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const inRow = drag.lastY >= r.top && drag.lastY <= r.bottom;
    if (inRow ? drag.lastX < cx : drag.lastY < cy) {
      beforeEl = cell;
      break;
    }
  }
  if (drag.el.nextElementSibling !== beforeEl) photoGridEl.insertBefore(drag.el, beforeEl);
}

function photoDragFrame() {
  const drag = photoDrag;
  if (!drag || !drag.active) return;
  const scroller = drag.scroller || mediaCardEl;
  if (scroller) {
    const r = scroller.getBoundingClientRect();
    const edge = Math.min(PHOTO_DRAG_EDGE, Math.max(24, r.height * 0.16));
    let velocity = 0;
    if (drag.lastY < r.top + edge) velocity = -((r.top + edge - drag.lastY) / edge);
    else if (drag.lastY > r.bottom - edge) velocity = (drag.lastY - (r.bottom - edge)) / edge;
    if (velocity) {
      const delta = Math.sign(velocity) * Math.max(2, Math.min(1, Math.abs(velocity)) * PHOTO_DRAG_MAX_SPEED);
      const before = scroller.scrollTop;
      scroller.scrollTop = before + delta;
      if (scroller.scrollTop !== before) updatePhotoDragPosition(drag);
    }
  }
  drag.raf = requestAnimationFrame(photoDragFrame);
}

function startPhotoDrag(drag) {
  drag.active = true;
  drag.prevIds = photoOrderIds();
  drag.scroller = mediaCardEl;
  drag.el.classList.add('dragging');
  photoGridEl.classList.add('is-dragging');
  document.body.classList.add('photo-dragging');
  updatePhotoDragPosition(drag);
  drag.raf = requestAnimationFrame(photoDragFrame);
}

async function commitPhotoReorder(prevIds, nextIds) {
  reorderPhotoItems(nextIds);
  photoBusy = true;
  renderPhotoGrid();
  try {
    await savePhotoOrder(nextIds);
  } catch (err) {
    reorderPhotoItems(prevIds);
    showToast(`保存照片顺序失败：${mediaErrorMessage(err)}`, 4800);
  } finally {
    photoBusy = false;
    renderPhotoGrid();
  }
}

function finishPhotoDrag(commit) {
  const drag = photoDrag;
  if (!drag) return;
  photoDrag = null;
  cancelAnimationFrame(drag.raf);
  drag.el.classList.remove('dragging');
  photoGridEl.classList.remove('is-dragging');
  document.body.classList.remove('photo-dragging');
  try {
    if (drag.el.hasPointerCapture(drag.pointerId)) drag.el.releasePointerCapture(drag.pointerId);
  } catch {
    /* ignore */
  }
  if (!drag.active) return;
  const nextIds = Array.from(photoGridEl.children, (el) => el.dataset.id).filter(Boolean);
  const prevIds = drag.prevIds || photoOrderIds();
  if (!commit || nextIds.length !== photoItems.length) {
    renderPhotoGrid();
    return;
  }
  if (nextIds.every((id, index) => id === prevIds[index])) return;
  commitPhotoReorder(prevIds, nextIds);
}

function onPhotoGridPointerDown(e) {
  if (e.isPrimary === false || e.button !== 0 || photoBusy || photoDrag) return;
  const cell = e.target.closest('.photo-item');
  if (!cell || cell.parentElement !== photoGridEl) return;
  if (e.target.closest('.photo-del')) return;
  const onHandle = !!e.target.closest('.photo-drag');
  if (e.pointerType !== 'mouse' && !onHandle) return;
  e.preventDefault();
  photoDrag = {
    pointerId: e.pointerId,
    el: cell,
    startX: e.clientX,
    startY: e.clientY,
    lastX: e.clientX,
    lastY: e.clientY,
    active: false,
    prevIds: null,
    scroller: mediaCardEl,
    raf: 0,
  };
  try {
    cell.setPointerCapture(e.pointerId);
  } catch {
    /* ignore */
  }
}

function onPhotoPointerMove(e) {
  const drag = photoDrag;
  if (!drag || e.pointerId !== drag.pointerId) return;
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
  if (!drag.active) {
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < PHOTO_DRAG_THRESHOLD) return;
    startPhotoDrag(drag);
  }
  if (e.cancelable) e.preventDefault();
  updatePhotoDragPosition(drag);
}

function onPhotoPointerUp(e) {
  if (!photoDrag || e.pointerId !== photoDrag.pointerId) return;
  finishPhotoDrag(true);
}

function onPhotoPointerCancel(e) {
  if (!photoDrag || e.pointerId !== photoDrag.pointerId) return;
  finishPhotoDrag(false);
}

const BUILTIN_BEATS_ENTRY = { name: '内置节拍', builtin: true };

// 只传 BGM 时沿用内置节拍，按 BGM 时长截掉超出部分
function builtinBeatsForDuration(duration) {
  return parseBeatsJson(JSON.stringify(builtinBeats), duration);
}

async function activateCustomMusic(bgm, beatsEntry, beats, toastText = '') {
  const beatsBuiltin = !!(beatsEntry && beatsEntry.builtin);
  const record = {
    bgmName: bgm.name,
    beatsName: beatsEntry ? beatsEntry.name : BUILTIN_BEATS_ENTRY.name,
    beatsBuiltin,
    size: bgm.size,
    duration: bgm.duration,
    beats,
    bgmBlob: bgm.blob,
  };
  await saveCustomMusic(record);
  audio.setCustomBgmVolume(customBgmVolume);
  audio.setBgmBuffer(bgm.buffer);
  activeBeats = beats;
  customMusic = {
    bgmName: record.bgmName,
    beatsName: record.beatsName,
    beatsBuiltin,
    size: record.size,
    duration: record.duration,
    beats,
    blob: bgm.blob,
    buffer: bgm.buffer,
  };
  pendingBgm = null;
  pendingBeats = null;
  if (toastText) showToast(toastText, 5200);
  else if (beatsBuiltin) showToast(`已启用自定义 BGM（${bgm.name}），节拍暂用内置，可再上传 beats.json 精确对齐`, 4800);
  else showToast(`已启用自定义 BGM（${bgm.name}）`, 3400);
}

async function initMedia() {
  try {
    const photos = await loadPhotos();
    let savedOrder = null;
    try {
      savedOrder = await loadPhotoOrder();
    } catch (err) {
      console.warn(err);
    }
    for (const record of applyPhotoOrder(photos, savedOrder)) photoItems.push(makePhotoItem(record));
  } catch (err) {
    console.warn(err);
    showToast(`读取本地照片失败：${mediaErrorMessage(err)}`, 5200);
  }
  renderPhotoGrid();

  try {
    await audioReady;
    let savedVolume = 1;
    try {
      savedVolume = await loadBgmVolume();
    } catch (err) {
      console.warn(err);
    }
    customBgmVolume = savedVolume;
    audio.setCustomBgmVolume(customBgmVolume);
    let saved = null;
    try {
      saved = await loadCustomMusic();
    } catch (err) {
      console.warn(err);
    }
    if (saved) {
      try {
        const buffer = await audio.decodeAudioBlob(saved.bgmBlob);
        const beats = parseBeatsJson(
          JSON.stringify({ bpm: saved.beats.bpm, beats_sec: saved.beats.beats_sec, strong_beats_sec: saved.beats.strong_beats_sec }),
          buffer.duration,
        );
        audio.setBgmBuffer(buffer);
        activeBeats = beats;
        const beatsBuiltin = saved.beatsBuiltin === true;
        customMusic = {
          bgmName: saved.bgmName || '自定义音乐',
          beatsName: saved.beatsName || (beatsBuiltin ? BUILTIN_BEATS_ENTRY.name : 'beats.json'),
          beatsBuiltin,
          size: saved.size || saved.bgmBlob.size,
          duration: buffer.duration,
          beats,
          blob: saved.bgmBlob,
          buffer,
        };
      } catch (err) {
        console.warn(err);
        try {
          await clearCustomMusic();
        } catch {
          /* ignore */
        }
        audio.useBuiltinBgm();
        activeBeats = builtinBeats;
        customMusic = null;
        showToast('已保存的自定义音乐无法解码，已恢复内置音乐', 4800);
      }
    } else {
      audio.useBuiltinBgm();
      activeBeats = builtinBeats;
    }
  } catch (err) {
    console.warn(err);
  }
  mediaReady = true;
  updateMusicUI();
  updateStartState();
}

const recorder = new CanvasRecorder({
  onSaved: (name) => {
    const meta = activeRecordMeta;
    activeRecordMeta = null;
    if (meta) trackEvent('record_saved', { ...meta });
    showToast(`录屏已保存：${name}`, 5600);
  },
  onFail: (text) => {
    const meta = activeRecordMeta;
    activeRecordMeta = null;
    if (meta) trackEvent('record_failed', { ...meta, reason: 'no_data' });
    showToast(text, 4800);
  },
  onEnd: () => restoreStage(),
});

// 录屏期间页面进入后台：立即取消本次录屏、清空演出状态并回到重播界面
function abortRecordingForBackground() {
  if (!recorder.active) return;
  const meta = activeRecordMeta;
  activeRecordMeta = null;
  if (meta) trackEvent('record_failed', { ...meta, reason: 'interrupted' });
  showRunning = false;
  showAnchored = false;
  events = [];
  eventIdx = 0;
  beatPlan = [];
  beatNext = 0;
  sheepList = [];
  recordFade = null;
  audio.stopBgm();
  audio.stopCrowd();
  rockets.clear();
  fireworks.clearShapes();
  fireworks.clearSmoke();
  resetPhotoCards();
  recordAskEl.classList.add('hidden');
  recorder.cancel();
  replayActionsEl.hidden = false;
  replayBtn.hidden = false;
  replayMediaBtn.hidden = false;
  fireworks.maxAmbient = layout.postAmbientMax;
  fireworks.setAmbientEnabled(true);
  fireworks.setAmbientInterval(1.2, 2.6);
  recordInterruptToastPending = true;
}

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

// ---------- 终章照片卡片（真实图片 + 圆角金边，DOM 叠加在画布上；横屏左右并排 / 竖屏上下堆叠） ----------
function cardSpec(i, solo) {
  return solo && layout.photo.solo ? layout.photo.solo : layout.photo.cards[i];
}

function cardMetrics(solo) {
  const p = layout.photo;
  if (!solo) return { maxW: p.maxW, maxH: p.maxH };
  return { maxW: p.soloMaxW ?? p.maxW, maxH: p.soloMaxH ?? p.maxH };
}

// 卡片按图片自身方向 contain 适配边界（不裁切、不变形，允许小图放大）；DOM 与 composite 录制用同一套比例
function sizeCardImage(c, item, metrics) {
  if (!item || !item.width || !item.height || !stageBox.w || !stageBox.h) return;
  const fit = Math.min((metrics.maxW * stageBox.w) / item.width, (metrics.maxH * stageBox.h) / item.height);
  c.img.style.width = `${Math.max(1, item.width * fit).toFixed(2)}px`;
  c.img.style.height = `${Math.max(1, item.height * fit).toFixed(2)}px`;
}

function refreshPhotoCardSizes() {
  for (const c of photoCards) {
    if (c.item && c.metrics && c.state) sizeCardImage(c, c.item, c.metrics);
  }
}

function preloadPhotoItem(item) {
  if (!item || item._preload) return;
  const img = new Image();
  img.decoding = 'async';
  img.src = item.url;
  item._preload = img;
}

function showPhotoCard(i, item, solo = false) {
  const c = photoCards[i];
  const spec = cardSpec(i, solo);
  setCardPlacement(c, spec);
  const metrics = cardMetrics(solo);
  c.item = item;
  c.metrics = metrics;
  c.el.style.setProperty('--card-max-w', String(metrics.maxW));
  c.el.style.setProperty('--card-max-h', String(metrics.maxH));
  sizeCardImage(c, item, metrics);
  c.img.src = item.url;
  item._preload = null;
  c.el.style.visibility = 'visible';
  c.state = { phase: 'in', age: 0 };
}

function hidePhotoCards() {
  for (const c of photoCards) {
    if (c.state && c.state.phase !== 'out') c.state = { phase: 'out', age: 0 };
  }
}

function resetPhotoCards() {
  photoCards.forEach((c, i) => {
    setCardPlacement(c, layout.photo.cards[i]);
    c.state = null;
    c.vis = null;
    c.item = null;
    c.metrics = null;
    c.el.style.visibility = 'hidden';
    c.el.style.opacity = '0';
    c.el.style.removeProperty('--card-max-w');
    c.el.style.removeProperty('--card-max-h');
    c.img.style.removeProperty('width');
    c.img.style.removeProperty('height');
  });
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

// 按当前 beats（内置或用户上传）生成节拍烟花排程：每拍都打、强拍加大；发射提前 launchDur 秒，让炸开时刻落在拍点上
function buildBeatPlan(showEnd, closingAt, thanksAt = Infinity) {
  const plan = [];
  const beatCfg = layout.beat;
  if (!beatCfg.enabled) return plan;
  const data = activeBeats;
  if (!data || !Array.isArray(data.beats_sec)) return plan;
  const strongBeats = Array.isArray(data.strong_beats_sec) ? data.strong_beats_sec : [];
  const { strong, normal, openingQuietUntil, closingAvoidBefore, closingAvoidAfter, thanksQuietBefore, endMargin } = beatCfg;
  const avoidFrom = closingAt - closingAvoidBefore;
  const avoidTo = closingAt + closingAvoidAfter;
  const quietFrom = thanksAt - thanksQuietBefore;
  const randIn = ([a, b]) => a + Math.random() * (b - a);
  const bx = layout.burstXScale;
  let strongIdx = 0;
  data.beats_sec.forEach((time, i) => {
    if (time < openingQuietUntil) return;
    if (time > showEnd - endMargin) return;
    if (time >= avoidFrom && time <= avoidTo) return;
    if (time >= quietFrom) return;
    const isStrong = strongBeats.some((s) => Math.abs(s - time) < 0.02);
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
      pos: [side * randIn(cfg.x) * bx, randIn(cfg.y), randIn(cfg.z)],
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

// 终章照片时段结束锚点 E：完整演出尽量对齐 60 秒，且音乐淡出结束要早于 BGM 实际结束
function computeFinaleAnchor(bgmDuration) {
  const F = TIMELINE.finaleLaunch;
  const tail = TIMELINE.finaleReplayDelay + RECORD_FADE.duration + RECORD_FADE.holdBlack;
  const duration =
    Number.isFinite(bgmDuration) && bgmDuration > 0 ? bgmDuration : FINALE_SCHEDULE.targetDuration + FINALE_SCHEDULE.bgmEndGuard;
  const targetEnd = Math.min(FINALE_SCHEDULE.targetDuration, duration - FINALE_SCHEDULE.bgmEndGuard);
  return Math.round(Math.max(F + 2, targetEnd - tail) * 1000) / 1000;
}

// 照片按时段均匀排布，空余时段穿插普通烟花；<10 张单张/轮，>=10 张双张/轮（奇数末张单人）
function buildFinaleSchedule(photoCount) {
  const F = TIMELINE.finaleLaunch;
  const bgmDuration = audio.bgmDuration() || activeBeats?.duration_sec || builtinBeats.duration_sec || FINALE_SCHEDULE.targetDuration;
  const anchor = computeFinaleAnchor(bgmDuration);
  const perRound = photoCount < FINALE_SCHEDULE.singlePhotoLimit ? 1 : 2;
  const rounds = Math.max(1, Math.ceil(photoCount / perRound));
  const slotCount = Math.max(FINALE_SCHEDULE.minSlots, rounds);
  const gap = (anchor - F) / (slotCount - 1);
  const slotTimes = Array.from({ length: slotCount }, (_, i) => F + i * gap);
  const photoSlotIndices = [];
  if (slotCount === rounds) {
    for (let i = 0; i < slotCount; i++) photoSlotIndices.push(i);
  } else {
    for (let j = 0; j < rounds; j++) {
      const idx = rounds === 1 ? Math.floor((slotCount - 1) / 2) : Math.round((j * (slotCount - 1)) / (rounds - 1));
      photoSlotIndices.push(idx);
    }
  }
  return { F, anchor, bgmDuration, perRound, rounds, slotCount, gap, slotTimes, photoSlotIndices };
}

function startShow() {
  const L = layout;
  if (!photoItems.length) {
    showToast('请先上传至少 1 张照片', 3600);
    return;
  }
  pickThemePatterns();
  replayActionsEl.hidden = true;
  replayBtn.hidden = true;
  replayMediaBtn.hidden = true;
  audio.setSfxMuted(false);
  fireworks.clearShapes();
  fireworks.clearSmoke();
  resetPhotoCards();
  fireworks.maxAmbient = L.ambientMax;
  rockets.clear();
  sheepList = [];
  beatPlan = [];
  beatNext = 0;
  events = [];
  eventIdx = 0;
  showT = 0;
  showRunning = true;
  showAnchored = audio.startBgm();
  const beatMode = L.beat.enabled;
  // 节拍烟花接管背景节奏时关掉随机背景烟花，避免节奏被冲散
  fireworks.setAmbientEnabled(!beatMode);
  fireworks.setAmbientInterval(1.1, 2.3);

  const at = (t, fn) => events.push({ t, fn });
  const burstX = L.burstXScale;
  const burstPos = (p) => v3([p[0] * burstX, p[1], p[2]]);
  const burst = (type, p, opts) => fireworks.launchBurstShell(type, burstPos(p), opts);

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
          burst('fountain', p, { palette: pal, launchDur: 0.42, power: 0.55 });
        } else if (r < 0.7) {
          const p = [side * (28 + Math.random() * 44), 12 + Math.random() * 16, -74 - Math.random() * 22];
          burst('peony', p, { palette: pal, launchDur: 0.62, power: 0.7 });
        } else {
          const p = [side * (28 + Math.random() * 44), 14 + Math.random() * 18, -76 - Math.random() * 22];
          burst('glitter', p, { palette: pal, launchDur: 0.6, power: 0.64 });
        }
      });
    }
  };

  // 0. 人群倒计时人声 BGM：到点整段播放，倒计时数字与“新年快乐”烟花按其人声节点发射
  at(CROWD_BGM.startAt, () => audio.startCrowd());

  // 0.1 氛围开场：倒计时两侧的烟花（错开数字起爆时刻，免得盖住人群喊数）
  const [c3, c2] = TIMELINE.countdownLaunches;
  at(0.05, () => burst('peony', [-42, 24, -74], { palette: 'pink', launchDur: 0.62, power: 0.72 }));
  at(c3 + 0.9, () => burst('willow', [-36, 32, -80], { palette: 'gold', launchDur: 0.78, power: 0.78 }));
  at(c2 + 0.88, () => burst('glitter', [42, 28, -78], { palette: 'blue', launchDur: 0.72, power: 0.68 }));

  // 1. 倒计时 3 → 2 → 1（起爆对齐人群喊声，图案在喊声最响时成形）
  ['3', '2', '1'].forEach((d, i) => {
    at(TIMELINE.countdownLaunches[i], () => {
      fireworks.launchShapeShell(patterns[d], v3(L.pos.digit), COUNTDOWN_SHELL);
    });
  });

  // 2. “2027” / “新年快乐” 两行（成形落在人群喊出“新年快乐”前后） + 全程低空连发、两侧大烟花陪衬
  const L1 = TIMELINE.line1Launch;
  at(L1 - 0.15, () => fireworks.setAmbientInterval(0.9, 1.9));
  at(L1, () => fireworks.launchShapeShell(patterns.line1, v3(L.pos.line1), TEXT_SHELL_A));
  at(TIMELINE.line2Launch, () => fireworks.launchShapeShell(patterns.line2, v3(L.pos.line2), TEXT_SHELL_B));
  if (!beatMode) {
    at(L1 + 0.5, () => burst('dahlia', [44, 30, -78], { palette: 'violet', launchDur: 0.82, power: 0.86 }));
    at(L1 + 1.6, () => burst('peony', [-46, 26, -74], { palette: 'pink', launchDur: 0.82, power: 0.82 }));
    at(L1 + 2.7, () => burst('glitter', [48, 34, -84], { palette: 'blue', launchDur: 0.82, power: 0.72 }));
    at(L1 + 3.85, () => burst('dahlia', [-40, 32, -82], { palette: 'gold', launchDur: 0.82, power: 0.86 }));
    barrage(L1 + 0.3, L1 + 4.8, 0.55);
  }

  // 3. 三只蹦跳小羊（各自配色 / 大小）+ 两侧烟花；在人声欢呼收尾时升起、人声落定后成形
  const S0 = TIMELINE.sheepLaunches[0];
  at(S0 - 0.15, () => fireworks.setAmbientInterval(0.85, 1.8));
  L.sheep.variants.forEach((v, i) => {
    const sheepPalette = currentTheme?.sheep?.[i] ?? v.colors;
    at(TIMELINE.sheepLaunches[i], () => {
      fireworks.launchShapeShell(sheepPatterns[i], v3(v.pos), {
        ...SHEEP_SHELL,
        shellColor: sheepPalette?.[1] ?? SHEEP_SHELL.shellColor,
        shape: { ...SHEEP_SHAPE, seed: 3000 + i * 97 },
        onSpawn: (fw) => sheepList.push({ fw, phase: L.sheep.phases[i] }),
      });
    });
  });
  if (!beatMode) {
    at(S0 + 0.85, () => burst('peony', [44, 26, -78], { palette: 'pink', launchDur: 0.82, power: 0.8 }));
    at(S0 + 2.05, () => burst('glitter', [-46, 32, -82], { palette: 'blue', launchDur: 0.82, power: 0.7 }));
    at(S0 + 3.45, () => burst('cascade', [42, 30, -76], { palette: 'purple', launchDur: 0.82, power: 0.86 }));
    at(S0 + 4.65, () => burst('willow', [-36, 34, -80], { palette: 'gold', launchDur: 0.82, power: 0.85 }));
    barrage(S0 + 0.3, S0 + 4.9, 0.6);
  }

  // 4. 终章引子：金色慧星从海平线升起，在最高处炸开大花
  at(TIMELINE.cometLaunch, () => {
    fireworks.launchComet(v3([0, 43, -74]), { dur: 1.95, palette: 'gold', type: 'grand', power: 1.2 });
  });

  // 5. 终章：按照片张数与 BGM 时长自适应排期（<10 张每轮 1 张居中；>=10 张每轮 2 张，奇数末张居中），
  //    空余时段穿插普通烟花；照片按各自方向 contain 展示在固定边界内
  const F = TIMELINE.finaleLaunch;
  const orderedPhotos = photoItems.slice();
  const ordered = FINALE_PHOTO_ORDER === 'random' ? shuffle(orderedPhotos) : orderedPhotos;
  const want = FINALE_PHOTO_COUNT > 0 ? Math.min(FINALE_PHOTO_COUNT, ordered.length) : ordered.length;
  const picks = ordered.slice(0, want);
  const count = picks.length;
  if (count === 0) {
    showToast('请先上传至少 1 张照片', 3600);
    return;
  }
  const sched = buildFinaleSchedule(count);
  const { anchor, perRound, slotCount, gap, slotTimes, photoSlotIndices } = sched;
  const roundBySlot = new Map(photoSlotIndices.map((slotIdx, roundIdx) => [slotIdx, roundIdx]));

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
  const fillerShells = [
    ['grand', 'gold'],
    ['dahlia', 'white'],
    ['cascade', 'purple'],
    ['willow', 'gold'],
    ['peony', 'pink'],
    ['dahlia', 'violet'],
    ['cascade', 'blue'],
    ['grand', 'pink'],
  ];
  let fillerIdx = 0;
  for (let i = 0; i < slotCount; i++) {
    const slotT = slotTimes[i];
    const roundIdx = roundBySlot.get(i);
    if (roundIdx !== undefined) {
      const start = roundIdx * perRound;
      const items = picks.slice(start, start + perRound);
      const solo = perRound === 1 || items.length === 1;
      at(Math.max(0, slotT - 0.35), () => items.forEach(preloadPhotoItem));
      items.forEach((item, k) => {
        const slotPos = solo && L.photo.soloSlot ? L.photo.soloSlot : L.photo.slots[k];
        const launchT = slotT + k * PHOTO_REVEAL.sideDelay;
        // 依次发射：火箭升到相框位置炸开金色大花，随后照片卡片淡入（单人/单张及奇数末张居中）
        at(launchT, () =>
          fireworks.launchBurstShell(PHOTO_REVEAL.type, v3(slotPos), {
            palette: PHOTO_REVEAL.palette,
            launchDur: PHOTO_REVEAL.launchDur,
            power: PHOTO_REVEAL.power,
            scale: L.photo.revealScale || 1,
          }),
        );
        at(launchT + PHOTO_REVEAL.launchDur, () => showPhotoCard(k, item, solo));
      });
      const hideT = i < slotCount - 1 ? slotTimes[i + 1] : anchor + TIMELINE.finaleClosingDelay - 0.6;
      at(hideT, () => hidePhotoCards());
      if (!beatMode) {
        const r = roundIdx;
        const [typeA, palA] = sideShells[r % sideShells.length];
        const [typeB, palB] = sideShells[(r + 3) % sideShells.length];
        const side = r % 2 === 0 ? -1 : 1;
        at(slotT + gap * 0.38, () =>
          burst(typeA, [side * (42 + (r % 3) * 3), 27 + (r % 4) * 2.5, -80 - (r % 2) * 5], {
            palette: palA,
            launchDur: 0.84,
            power: 0.84,
          }),
        );
        at(slotT + gap * 0.67, () =>
          burst(typeB, [-side * (40 + ((r + 1) % 3) * 3), 31 + ((r + 2) % 3) * 2.5, -84 - (r % 2) * 3], {
            palette: palB,
            launchDur: 0.84,
            power: 0.76,
          }),
        );
      }
    } else {
      // 空余时段穿插普通特色烟花（两发大烟花 + 两发低空小花），让节奏不断档
      const fi = fillerIdx++;
      const [typeA, palA] = fillerShells[fi % fillerShells.length];
      const [typeB, palB] = fillerShells[(fi + 3) % fillerShells.length];
      const side = fi % 2 === 0 ? -1 : 1;
      at(slotT, () =>
        burst(typeA, [side * (38 + (fi % 3) * 4), 30 + (fi % 4) * 2.2, -80 - (fi % 2) * 5], {
          palette: palA,
          launchDur: 0.86,
          power: 1.0,
        }),
      );
      at(slotT + 0.16, () =>
        burst(typeB, [-side * (35 + ((fi + 1) % 3) * 4), 26 + ((fi + 2) % 3) * 2.5, -78 - (fi % 2) * 4], {
          palette: palB,
          launchDur: 0.82,
          power: 0.9,
        }),
      );
      const lowA = [side * (18 + Math.random() * 12), 14 + Math.random() * 6, -74 - Math.random() * 8];
      const lowB = [-side * (18 + Math.random() * 12), 14 + Math.random() * 6, -74 - Math.random() * 8];
      at(slotT + 0.05, () => burst('glitter', lowA, { palette: pickPalette(), launchDur: 0.68, power: 0.7 }));
      at(slotT + 0.32, () => burst('peony', lowB, { palette: pickPalette(), launchDur: 0.66, power: 0.66 }));
    }
  }

  // 6. 收尾齐放（固定锚点 E 之后，1~20 张照片都落在相近的总时长）
  const C = anchor + TIMELINE.finaleClosingDelay;
  const thanksT = anchor + TIMELINE.finaleThanksDelay;
  const thanksT2 = thanksT + TIMELINE.finaleThanksStagger;
  const replayAt = anchor + TIMELINE.finaleReplayDelay;
  beatPlan = buildBeatPlan(replayAt, C, thanksT);
  beatNext = 0;
  at(C - 0.6, () => hidePhotoCards());
  at(C, () => burst('grand', [0, 40, -76], { palette: 'white', launchDur: 0.9, power: 1.3 }));
  at(C + 0.25, () => burst('dahlia', [-40, 30, -78], { palette: 'pink', launchDur: 0.86, power: 1.0 }));
  at(C + 0.4, () => burst('cascade', [40, 30, -78], { palette: 'purple', launchDur: 0.86, power: 1.0 }));
  at(C + 0.65, () => burst('willow', [-46, 34, -84], { palette: 'gold', launchDur: 0.88, power: 1.0 }));
  at(C + 0.82, () => burst('glitter', [44, 35, -82], { palette: 'blue', launchDur: 0.84, power: 0.9 }));
  at(C + 1.05, () => burst('glitter', [0, 27, -70], { palette: 'pink', launchDur: 0.82, power: 0.9 }));
  at(C + 1.3, () => burst('peony', [-24, 38, -86], { palette: 'gold', launchDur: 0.86, power: 0.92 }));
  at(C + 1.45, () => burst('dahlia', [26, 38, -86], { palette: 'violet', launchDur: 0.86, power: 0.96 }));

  at(C - 0.35, () => {
    fireworks.maxAmbient = L.closingAmbientMax;
    fireworks.setAmbientInterval(0.55, 1.25);
  });
  // 7. 收尾齐放之后：“2027 / 皆得所愿”两行文字烟花依次在画面中央成形，作为终章告别
  at(thanksT - 0.35, () => {
    fireworks.maxAmbient = L.thanksAmbientMax;
    fireworks.setAmbientInterval(1.4, 2.6);
  });
  at(thanksT, () => fireworks.launchShapeShell(patterns.thanks1, v3(L.pos.line1), THANKS_SHELL));
  at(thanksT2, () => fireworks.launchShapeShell(patterns.thanks2, v3(L.pos.line2), THANKS_SHELL));
  const finishEnding = () => {
    replayActionsEl.hidden = false;
    replayBtn.hidden = false;
    replayMediaBtn.hidden = false;
    recorder.stop();
    fireworks.maxAmbient = L.postAmbientMax;
    fireworks.setAmbientInterval(1.2, 2.6);
    if (beatMode) fireworks.setAmbientEnabled(true);
  };
  at(replayAt, () => {
    if (recording && compositor && RECORD_FADE.duration > 0) {
      // 录屏结尾：冻结最后一帧渐暗到黑屏，保持黑帧后再停止录制并显示重播
      recordFade = {
        startMs: performance.now(),
        durMs: RECORD_FADE.duration * 1000,
        holdMs: RECORD_FADE.holdBlack * 1000,
        snapped: false,
        finished: false,
        finish: finishEnding,
      };
      // 音乐淡出覆盖渐暗 + 黑屏保持全程，避免黑屏帧里音乐先停
      audio.fadeOutBgm(RECORD_FADE.duration + RECORD_FADE.holdBlack);
    } else {
      finishEnding();
      audio.fadeOutBgm(BGM.fadeOut);
    }
  });

  events.sort((a, b) => a.t - b.t);
}

// ---------- 照片 / 音乐管理交互 ----------
function clearBeatsHelpTimers() {
  clearTimeout(beatsHelpHoverTimer);
  clearTimeout(beatsHelpCloseTimer);
  beatsHelpHoverTimer = 0;
  beatsHelpCloseTimer = 0;
}

function positionBeatsHelp() {
  if (!beatsHelpOpen) return;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const trigger = beatsHelpBtn.getBoundingClientRect();
  const margin = 12;
  const gap = 10;
  const spaceBelow = vh - trigger.bottom - gap - margin;
  const spaceAbove = trigger.top - gap - margin;
  const sheet = vw <= 640 || vh <= 560 || Math.max(spaceBelow, spaceAbove) < 220;
  beatsHelpPopover.classList.toggle('sheet', sheet);
  if (sheet) {
    beatsHelpPopover.style.left = '';
    beatsHelpPopover.style.top = '';
    beatsHelpPopover.style.maxHeight = '';
    return;
  }
  beatsHelpPopover.style.maxHeight = '';
  const natural = beatsHelpPopover.getBoundingClientRect();
  const w = natural.width || 430;
  const h = natural.height || 420;
  const placeAbove = spaceBelow < h && spaceAbove > spaceBelow;
  const maxHeight = Math.max(180, Math.min(560, Math.floor(placeAbove ? spaceAbove : spaceBelow)));
  beatsHelpPopover.style.maxHeight = `${maxHeight}px`;
  const actual = beatsHelpPopover.getBoundingClientRect();
  let left = trigger.left + trigger.width / 2 - (actual.width || w) / 2;
  left = Math.max(margin, Math.min(left, vw - (actual.width || w) - margin));
  let top = placeAbove ? trigger.top - gap - actual.height : trigger.bottom + gap;
  top = Math.max(margin, Math.min(top, vh - actual.height - margin));
  beatsHelpPopover.style.left = `${Math.round(left)}px`;
  beatsHelpPopover.style.top = `${Math.round(top)}px`;
}

function openBeatsHelp(pinned = false) {
  clearBeatsHelpTimers();
  if (pinned) beatsHelpPinned = true;
  if (!beatsHelpOpen) {
    beatsHelpOpen = true;
    beatsHelpPopover.hidden = false;
    beatsHelpBtn.setAttribute('aria-expanded', 'true');
  }
  beatsHelpBackdrop.hidden = !beatsHelpPinned;
  positionBeatsHelp();
}

function closeBeatsHelp() {
  clearBeatsHelpTimers();
  if (!beatsHelpOpen && beatsHelpPopover.hidden) return;
  beatsHelpOpen = false;
  beatsHelpPinned = false;
  beatsHelpClosedAt = performance.now();
  beatsHelpPopover.hidden = true;
  beatsHelpBackdrop.hidden = true;
  beatsHelpPopover.classList.remove('sheet');
  beatsHelpPopover.style.left = '';
  beatsHelpPopover.style.top = '';
  beatsHelpPopover.style.maxHeight = '';
  beatsHelpBtn.setAttribute('aria-expanded', 'false');
}

function scheduleBeatsHelpClose() {
  if (beatsHelpPinned || !beatsHelpOpen) return;
  clearTimeout(beatsHelpCloseTimer);
  beatsHelpCloseTimer = setTimeout(() => {
    if (beatsHelpOpen && !beatsHelpPinned) closeBeatsHelp();
  }, 170);
}

async function copyBeatsPrompt() {
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(BEATS_AI_PROMPT);
      ok = true;
    }
  } catch {
    ok = false;
  }
  if (!ok) {
    const prevFocus = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = BEATS_AI_PROMPT;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
  }
  if (!ok) {
    copyBeatsPromptStatusEl.textContent = '复制失败，请手动选中';
    showToast('复制失败，请手动选中提示词复制', 4200);
    return;
  }
  copyBeatsPromptBtn.textContent = '已复制';
  copyBeatsPromptStatusEl.textContent = '提示词已复制';
  clearTimeout(beatsCopyStatusTimer);
  beatsCopyStatusTimer = setTimeout(() => {
    copyBeatsPromptBtn.textContent = '复制提示词';
    copyBeatsPromptStatusEl.textContent = '';
  }, 1800);
  showToast('提示词已复制，可发给豆包等 AI 工具', 3200);
}

function openMediaModal() {
  mediaModalEl.classList.remove('hidden');
}

function closeMediaModal() {
  closeBeatsHelp();
  if (photoDrag) finishPhotoDrag(false);
  mediaModalEl.classList.add('hidden');
}

function validateBgmFile(file) {
  if (!file || !file.size) throw new Error('BGM 文件为空');
  const looksAudio = (file.type && file.type.startsWith('audio/')) || /\.(mp3|wav|ogg|m4a|aac|flac|opus|webm)$/i.test(file.name || '');
  if (!looksAudio) throw new Error('请选择 MP3 / WAV / OGG / M4A 等音频文件作为 BGM');
  const maxMb = Math.round(MEDIA_LIMITS.maxBgmBytes / (1024 * 1024));
  if (file.size > MEDIA_LIMITS.maxBgmBytes) throw new Error(`BGM 文件不能超过 ${maxMb}MB`);
}

function validateBeatsFile(file) {
  if (!file || !file.size) throw new Error('beats.json 文件为空');
  const name = file.name || '';
  if (!/\.json$/i.test(name) && !(file.type && /json/i.test(file.type))) throw new Error('请选择 .json 格式的节拍文件');
}

async function handlePhotoFiles(fileList) {
  const files = Array.from(fileList || []);
  if (!files.length || photoBusy || photoDrag) return;
  const remaining = MEDIA_LIMITS.maxPhotos - photoItems.length;
  if (remaining <= 0) {
    const msg = `最多上传 ${MEDIA_LIMITS.maxPhotos} 张照片`;
    setPhotoWarning(msg);
    showToast(msg, 3600);
    return;
  }
  const warnings = [];
  if (files.length > remaining) warnings.push(`最多 ${MEDIA_LIMITS.maxPhotos} 张，已忽略多出的 ${files.length - remaining} 张`);
  const toProcess = files.slice(0, remaining);
  photoBusy = true;
  setPhotoWarning('');
  updateStartState();
  let added = 0;
  for (const file of toProcess) {
    try {
      const record = await processPhotoFile(file);
      await savePhoto(record);
      photoItems.push(makePhotoItem(record));
      added++;
      renderPhotoGrid();
    } catch (err) {
      warnings.push(`${file.name || '图片'}：${mediaErrorMessage(err)}`);
    }
  }
  if (added > 0) {
    try {
      await persistCurrentPhotoOrder();
    } catch (err) {
      console.warn(err);
    }
  }
  photoBusy = false;
  renderPhotoGrid();
  if (warnings.length) {
    setPhotoWarning(warnings.join('；'));
    showToast(warnings[0], 5600);
  } else if (added > 0) {
    showToast(`已添加 ${added} 张照片`, 2400);
  }
}

async function handleDeletePhoto(id) {
  if (photoBusy || photoDrag) return;
  const idx = photoItems.findIndex((p) => p.id === id);
  if (idx < 0) return;
  const item = photoItems[idx];
  photoBusy = true;
  updateStartState();
  try {
    await deletePhoto(id);
    photoItems.splice(idx, 1);
    disposePhotoItem(item);
    try {
      await persistCurrentPhotoOrder();
    } catch (err) {
      console.warn(err);
    }
  } catch (err) {
    showToast(`删除照片失败：${mediaErrorMessage(err)}`, 4200);
  } finally {
    photoBusy = false;
    renderPhotoGrid();
  }
}

async function handleClearPhotos() {
  if (photoBusy || photoDrag || !photoItems.length) return;
  if (!window.confirm('确定清空全部已上传照片吗？')) return;
  photoBusy = true;
  updateStartState();
  try {
    await clearPhotos();
    try {
      await clearPhotoOrder();
    } catch (err) {
      console.warn(err);
    }
    for (const item of photoItems) disposePhotoItem(item);
    photoItems.length = 0;
    setPhotoWarning('');
    showToast('已清空照片', 2200);
  } catch (err) {
    showToast(`清空照片失败：${mediaErrorMessage(err)}`, 4200);
  } finally {
    photoBusy = false;
    renderPhotoGrid();
  }
}

openMediaBtn.addEventListener('click', openMediaModal);
replayMediaBtn.addEventListener('click', openMediaModal);
closeMediaBtn.addEventListener('click', closeMediaModal);
mediaModalEl.addEventListener('click', (e) => {
  if (e.target === mediaModalEl) closeMediaModal();
});
beatsHelpBtn.addEventListener('pointerenter', (e) => {
  if (e.pointerType !== 'mouse') return;
  if (performance.now() - beatsHelpClosedAt < 350) return;
  clearTimeout(beatsHelpCloseTimer);
  beatsHelpCloseTimer = 0;
  if (beatsHelpOpen) return;
  clearTimeout(beatsHelpHoverTimer);
  beatsHelpHoverTimer = setTimeout(() => {
    beatsHelpHoverTimer = 0;
    if (!beatsHelpOpen) openBeatsHelp(false);
  }, 120);
});
beatsHelpBtn.addEventListener('pointerleave', (e) => {
  if (e.pointerType !== 'mouse') return;
  clearTimeout(beatsHelpHoverTimer);
  beatsHelpHoverTimer = 0;
  scheduleBeatsHelpClose();
});
beatsHelpPopover.addEventListener('pointerenter', (e) => {
  if (e.pointerType !== 'mouse') return;
  clearTimeout(beatsHelpCloseTimer);
  beatsHelpCloseTimer = 0;
});
beatsHelpPopover.addEventListener('pointerleave', (e) => {
  if (e.pointerType !== 'mouse') return;
  scheduleBeatsHelpClose();
});
beatsHelpBtn.addEventListener('click', () => {
  if (beatsHelpOpen && beatsHelpPinned) closeBeatsHelp();
  else openBeatsHelp(true);
});
beatsHelpCloseBtn.addEventListener('click', closeBeatsHelp);
beatsHelpBackdrop.addEventListener('click', closeBeatsHelp);
copyBeatsPromptBtn.addEventListener('click', copyBeatsPrompt);
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!beatsHelpOpen) return;
    if (e.target === beatsHelpBackdrop) return;
    if (beatsHelpPopover.contains(e.target) || beatsHelpBtn.contains(e.target)) return;
    closeBeatsHelp();
  },
  true,
);
mediaCardEl.addEventListener(
  'scroll',
  () => {
    if (beatsHelpOpen) positionBeatsHelp();
  },
  { passive: true },
);
window.addEventListener('resize', () => {
  if (beatsHelpOpen) positionBeatsHelp();
});
window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (!mediaModalEl.classList.contains('hidden')) {
    if (beatsHelpOpen) {
      closeBeatsHelp();
      beatsHelpBtn.focus();
      return;
    }
    closeMediaModal();
    return;
  }
  if (!recordAskEl.classList.contains('hidden')) closeRecordAsk();
});

addPhotosBtn.addEventListener('click', () => {
  if (!photoBusy && !photoDrag) photoInput.click();
});

clearPhotosBtn.addEventListener('click', handleClearPhotos);

photoInput.addEventListener('change', async () => {
  const files = photoInput.files ? Array.from(photoInput.files) : [];
  photoInput.value = '';
  await handlePhotoFiles(files);
});

photoGridEl.addEventListener('click', (e) => {
  const btn = e.target.closest('.photo-del');
  if (btn && btn.dataset.id) handleDeletePhoto(btn.dataset.id);
});
photoGridEl.addEventListener('pointerdown', onPhotoGridPointerDown);
window.addEventListener('pointermove', onPhotoPointerMove, { passive: false });
window.addEventListener('pointerup', onPhotoPointerUp);
window.addEventListener('pointercancel', onPhotoPointerCancel);
window.addEventListener('blur', () => {
  if (photoDrag) finishPhotoDrag(false);
});

uploadBgmBtn.addEventListener('click', () => {
  if (!musicBusy) bgmInput.click();
});

uploadBeatsBtn.addEventListener('click', () => {
  if (!musicBusy) beatsInput.click();
});

bgmVolumeSlider.addEventListener('input', () => {
  readBgmVolumeFromSlider();
  clearTimeout(bgmVolumeSaveTimer);
  bgmVolumeSaveTimer = setTimeout(() => {
    bgmVolumeSaveTimer = 0;
    persistBgmVolume();
  }, 160);
});

bgmVolumeSlider.addEventListener('change', () => {
  readBgmVolumeFromSlider();
  clearTimeout(bgmVolumeSaveTimer);
  bgmVolumeSaveTimer = 0;
  persistBgmVolume();
});

resetMusicBtn.addEventListener('click', async () => {
  if (musicBusy) return;
  musicBusy = true;
  pendingBgm = null;
  pendingBeats = null;
  audio.useBuiltinBgm();
  activeBeats = builtinBeats;
  customMusic = null;
  updateMusicUI();
  updateStartState();
  let failed = null;
  try {
    await clearCustomMusic();
  } catch (err) {
    failed = err;
  }
  musicBusy = false;
  updateMusicUI();
  updateStartState();
  if (failed) showToast(`已切回内置音乐，但清除本地自定义音乐失败：${mediaErrorMessage(failed)}`, 5200);
  else showToast('已恢复内置音乐', 2600);
});

bgmInput.addEventListener('change', async () => {
  const file = bgmInput.files && bgmInput.files[0];
  bgmInput.value = '';
  if (!file || musicBusy) return;
  musicBusy = true;
  updateMusicUI();
  updateStartState();
  try {
    validateBgmFile(file);
    const buffer = await audio.decodeAudioBlob(file);
    if (!buffer || !Number.isFinite(buffer.duration) || buffer.duration <= 0) throw new Error('BGM 解码失败，请换一个音频文件');
    if (buffer.duration < MEDIA_LIMITS.minBgmDuration) {
      throw new Error(
        `BGM 时长过短（${buffer.duration.toFixed(1)}s），至少需要 ${MEDIA_LIMITS.minBgmDuration} 秒，建议使用约 60 秒的音乐`,
      );
    }
    pendingBgm = { name: file.name || '自定义音乐', size: file.size, blob: file, duration: buffer.duration, buffer };
    if (pendingBeats) {
      let beats = null;
      let beatsError = null;
      try {
        beats = parseBeatsJson(pendingBeats.text, pendingBgm.duration);
      } catch (err) {
        beatsError = err;
        pendingBeats = null;
      }
      if (beats) {
        await activateCustomMusic(pendingBgm, pendingBeats, beats);
      } else {
        await activateCustomMusic(
          pendingBgm,
          BUILTIN_BEATS_ENTRY,
          builtinBeatsForDuration(pendingBgm.duration),
          `${mediaErrorMessage(beatsError)}；已改用内置节拍启用 BGM`,
        );
      }
    } else {
      await activateCustomMusic(pendingBgm, BUILTIN_BEATS_ENTRY, builtinBeatsForDuration(pendingBgm.duration));
    }
  } catch (err) {
    showToast(mediaErrorMessage(err), 5600);
  } finally {
    musicBusy = false;
    updateMusicUI();
    updateStartState();
  }
});

beatsInput.addEventListener('change', async () => {
  const file = beatsInput.files && beatsInput.files[0];
  beatsInput.value = '';
  if (!file || musicBusy) return;
  musicBusy = true;
  updateMusicUI();
  updateStartState();
  try {
    validateBeatsFile(file);
    const text = await file.text();
    const preview = parseBeatsJson(text);
    const entry = { name: file.name || 'beats.json', text, preview };
    if (pendingBgm) {
      let beats = null;
      try {
        beats = parseBeatsJson(text, pendingBgm.duration);
      } catch (err) {
        pendingBeats = null;
        throw err;
      }
      pendingBeats = entry;
      await activateCustomMusic(pendingBgm, entry, beats);
    } else if (customMusic) {
      const beats = parseBeatsJson(text, customMusic.duration);
      const bgm = {
        name: customMusic.bgmName,
        size: customMusic.size,
        blob: customMusic.blob,
        duration: customMusic.duration,
        buffer: customMusic.buffer,
      };
      await activateCustomMusic(bgm, entry, beats, `已按 beats.json 更新节拍（${entry.name}）`);
    } else {
      pendingBeats = entry;
      showToast(`已选择 beats.json（${preview.beats_sec.length} 拍），请再上传对应的 BGM 才能启用`, 4400);
    }
  } catch (err) {
    showToast(mediaErrorMessage(err), 5600);
  } finally {
    musicBusy = false;
    updateMusicUI();
    updateStartState();
  }
});

function checkShowReady(returnToIntro = false) {
  if (!mediaReady || photoBusy || musicBusy) {
    showToast('本地照片或音乐还在处理中，请稍候', 3200);
    return false;
  }
  if (photoItems.length === 0) {
    if (returnToIntro) introEl.classList.remove('hidden');
    showToast('请先上传至少 1 张照片', 3600);
    return false;
  }
  if (pendingBgm || pendingBeats) {
    if (returnToIntro) introEl.classList.remove('hidden');
    openMediaModal();
    showToast(pendingBeats && !pendingBgm ? '请先补传对应的 BGM，或恢复内置音乐' : '自定义音乐尚未启用成功，请重新上传或恢复内置音乐', 4600);
    return false;
  }
  return true;
}

async function beginShow() {
  if (!checkShowReady(true)) return;
  const wasRecording = recording;
  await audio.unlock();
  await audioReady;
  if (document.visibilityState === 'hidden') return;
  if (wasRecording && !recording) return;
  introEl.classList.add('hidden');
  recordAskEl.classList.add('hidden');
  if (!recording) syncOrientation();
  startShow();
}

function openRecordAsk(returnFocus = startBtn) {
  if (!CanvasRecorder.supported()) return false;
  recordAskReturnFocus = returnFocus;
  if (!recordOrientationTouched) recordOrientation = layoutKey;
  updateOrientationUI();
  updateQualityLabels();
  recordAskEl.classList.remove('hidden');
  trackEvent('record_ask_open', { entry: returnFocus === replayBtn ? 'replay' : 'start' });
  return true;
}

function closeRecordAsk() {
  if (recordStarting || recordAskEl.classList.contains('hidden')) return;
  recordAskEl.classList.add('hidden');
  const target = recordAskReturnFocus && !recordAskReturnFocus.hidden ? recordAskReturnFocus : startBtn;
  if (typeof target.focus === 'function') target.focus();
}

startBtn.addEventListener('click', () => {
  if (startBtn.disabled) return;
  if (photoItems.length === 0) {
    showToast('请先上传至少 1 张照片', 3600);
    return;
  }
  if (pendingBgm || pendingBeats) {
    openMediaModal();
    showToast(pendingBeats && !pendingBgm ? '请先补传对应的 BGM，或恢复内置音乐' : '自定义音乐尚未启用成功，请重新上传或恢复内置音乐', 4600);
    return;
  }
  if (!openRecordAsk(startBtn)) beginShow();
});

recordCloseBtn.addEventListener('click', closeRecordAsk);
recordAskEl.addEventListener('click', (e) => {
  if (e.target === recordAskEl) closeRecordAsk();
});

recordNoBtn.addEventListener('click', () => {
  beginShow();
});

orientationBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (recordStarting) return;
    const next = btn.dataset.orientation;
    recordOrientation = next === 'portrait' || next === 'rotated' ? next : 'landscape';
    recordOrientationTouched = true;
    updateOrientationUI();
    updateQualityLabels();
  });
});

qualityBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    if (recordStarting) return;
    recordQuality = btn.dataset.quality || 'hd';
    qualityBtns.forEach((b) => {
      const on = b === btn;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
    });
  });
});

recordYesBtn.addEventListener('click', async () => {
  if (recordStarting) return;
  recordStarting = true;
  recordSetupInterrupted = false;
  recordCloseBtn.disabled = true;
  recordYesBtn.disabled = true;
  recordNoBtn.disabled = true;
  let ok = false;
  let hintActive = false;
  let aborted = false;
  try {
    const checkpoint = () => {
      if (recordSetupInterrupted || document.visibilityState === 'hidden') throw RECORD_ABORTED;
    };
    checkpoint();
    // 按弹窗中选择的视频方向切换演出布局与录制档位（PC 也可直接录竖屏 / 旋转横屏）
    const mode = recordOrientation === 'rotated' ? 'rotated' : recordOrientation === 'portrait' ? 'portrait' : 'landscape';
    const targetOrientation = mode === 'portrait' ? 'portrait' : 'landscape';
    const profKeys = QUALITY_PROFILE_KEYS[mode] || QUALITY_PROFILE_KEYS.landscape;
    const prof = RECORD_PROFILES[profKeys[recordQuality]] || RECORD_PROFILES[profKeys.hd];
    if (layoutKey !== targetOrientation) applyLayout(targetOrientation);

    // 全屏必须在点击手势内同步发起（隐藏鼠标天然成立：画布流本来就不含鼠标）；
    // 先锁住录制舞台，全屏切换引发的 resize 不会改动舞台像素尺寸
    recording = true;
    recordMode = mode;
    clearRecordHint();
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
        /* 全屏不可用（如无头/被拒绝）时按当前舞台尺寸继续录制 */
      }
    }
    checkpoint();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    checkpoint();

    document.documentElement.classList.add('recording');
    const box = layoutStageBox();
    recordCss = {
      w: box.w || (prof.rotated ? prof.height : prof.width),
      h: box.h || (prof.rotated ? prof.width : prof.height),
    };
    if (!compositor || compositor.width !== prof.width || compositor.height !== prof.height) {
      compositor = new StageCompositor(prof.width, prof.height);
    }

    // 旋转横屏：等引导视频可播后从头播放；加载失败则自动跳过引导直接录演出
    let hintDuration = 0;
    if (mode === 'rotated') {
      let hintOk = false;
      try {
        hintOk = await prepareRotateHint();
      } catch {
        hintOk = false;
      }
      checkpoint();
      if (hintOk) hintDuration = rotateHintDuration();
      else showToast('旋转引导视频加载失败，已跳过引导', 4200);
    }

    if (mode === 'rotated' && hintDuration > 0) {
      // 提前解锁音频；引导期间保持静音（屏蔽环境烟花音效并停掉上一场残留），到叠化起点再 startShow 让演出与音乐从 0 开始
      audio.stopBgm();
      audio.stopCrowd();
      audio.setSfxMuted(true);
      try {
        await audioReady;
        await audio.unlock();
      } catch {
        /* ignore */
      }
      checkpoint();
      // 预绘第一帧引导画面，避免录制开头出现上一帧残留
      if (compositor) {
        try {
          compositor.drawHint(rotateHintVideoEl, 1);
        } catch {
          /* ignore */
        }
      }
    }

    checkpoint();
    audioMix = audio.createRecordingStream();
    ok = recorder.start(compositor.canvas, audioMix, prof);
    const recordMeta = { orientation: mode, quality: recordQuality };
    if (mode === 'rotated') recordMeta.hint_ok = hintDuration > 0;
    if (!ok) {
      trackEvent('record_failed', { ...recordMeta, reason: 'start_failed' });
      restoreStage();
    } else {
      activeRecordMeta = recordMeta;
      trackEvent('record_start', { ...recordMeta });
      if (mode === 'rotated' && hintDuration > 0) {
        hintActive = true;
        introEl.classList.add('hidden');
        recordAskEl.classList.add('hidden');
        recordHint = {
          duration: hintDuration,
          crossfade: Math.min(ROTATE_HINT.crossfade, hintDuration),
          showStarted: false,
          playFailed: false,
          lastCt: 0,
          lastMoveAt: 0,
        };
        if (rotateHintVideoEl) {
          try {
            compositor.drawHint(rotateHintVideoEl, 1);
          } catch {
            /* ignore */
          }
          setRotateHintPreview(1);
          try {
            const p = rotateHintVideoEl.play();
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                if (recordHint) recordHint.playFailed = true;
              });
            }
          } catch {
            recordHint.playFailed = true;
          }
        }
      }
    }
  } catch (err) {
    if (err !== RECORD_ABORTED) throw err;
    aborted = true;
    restoreStage();
  } finally {
    recordStarting = false;
    recordCloseBtn.disabled = false;
    recordYesBtn.disabled = false;
    recordNoBtn.disabled = false;
  }
  if (aborted) {
    recordSetupInterrupted = false;
    return;
  }
  if (hintActive) return;
  beginShow();
  if (!ok) showToast('未能开启录屏，直接开始播放', 4200);
});

replayBtn.addEventListener('click', async () => {
  if (!checkShowReady()) return;
  if (openRecordAsk(replayBtn)) return;
  if (!recording) syncOrientation();
  await audioReady;
  if (document.visibilityState === 'hidden') return;
  startShow();
});

function queueAudioVisibilityPause(paused) {
  visibilityAudioTask = visibilityAudioTask.then(async () => {
    if (paused) await audio.suspendForBackground();
    else await audio.resumeFromBackground();
  });
}

// 页面隐藏：普通演出冻结音频时钟，回来接着播；录屏或录制准备期间则取消本次录屏，避免录到后台冻结画面
function handleVisibilityChange() {
  if (document.visibilityState === 'hidden') {
    if (recordStarting) {
      recordSetupInterrupted = true;
      recordInterruptToastPending = true;
      if (recording) {
        audio.stopBgm();
        audio.stopCrowd();
        restoreStage();
      }
      return;
    }
    if (recording) {
      abortRecordingForBackground();
      return;
    }
    if (showRunning) {
      audioPausedByHide = true;
      queueAudioVisibilityPause(true);
    }
    return;
  }
  if (audioPausedByHide) {
    audioPausedByHide = false;
    queueAudioVisibilityPause(false);
  }
  if (recordInterruptToastPending) {
    recordInterruptToastPending = false;
    showToast('页面进入后台，本次录屏已取消，请重新开始', 5200);
  }
}
document.addEventListener('visibilitychange', handleVisibilityChange);

updateMusicUI();
updateStartState();
mediaInit = initMedia();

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
  const sheepCfg = layout.sheep;
  for (const s of sheepList) {
    if (!s.fw.alive) continue;
    const t = s.fw.time;
    const b = Math.abs(Math.sin(sheepCfg.omega * t + s.phase));
    s.fw.uniforms.uBounce.value = b * sheepCfg.bounceAmp;
    const sy = 0.88 + 0.17 * b;
    s.fw.uniforms.uScale.value.set(1 + (1 - sy) * 0.75, sy, 1);
  }

  composer.render();
  if (recording && compositor) {
    if (recordFade) {
      if (!recordFade.snapped) {
        drawRecordScene();
        compositor.snapshot();
        recordFade.snapped = true;
        recordFade.startMs = now;
      }
      const elapsed = Math.max(0, now - recordFade.startMs);
      const alpha = recordFade.durMs > 0 ? Math.min(1, elapsed / recordFade.durMs) : 1;
      compositor.drawFade(alpha);
      if (!recordFade.finished && elapsed >= recordFade.durMs + recordFade.holdMs) {
        recordFade.finished = true;
        recordFade.finish();
      }
    } else if (recordHint) {
      // 旋转横屏：按引导视频自身的播放进度推进：整段播放引导 → 最后 crossfade 秒淡入叠化到旋转后的演出
      // （演出与声音从叠化起点开始；无头/低帧率下视频进度落后墙钟也不会截断引导）
      const hint = recordHint;
      const v = rotateHintVideoEl;
      const crossStart = Math.max(0, hint.duration - hint.crossfade);
      const ct = v ? v.currentTime : hint.duration;
      if (!hint.lastMoveAt) hint.lastMoveAt = now;
      if (ct > hint.lastCt + 0.001 || ct < hint.lastCt - 0.05) {
        hint.lastCt = ct;
        hint.lastMoveAt = now;
      }
      const ended = !v || v.ended;
      const stalled = hint.playFailed || (!ended && now - hint.lastMoveAt > 1600);
      if (stalled) {
        // 播放失败/停滞兜底：跳到演出画面，避免录屏卡在引导帧
        if (!hint.showStarted) {
          hint.showStarted = true;
          startShow();
        }
        drawRecordScene();
        clearRecordHint();
      } else if (!hint.showStarted && ct < crossStart) {
        compositor.drawHint(v, 1);
        setRotateHintPreview(1);
      } else {
        if (!hint.showStarted) {
          hint.showStarted = true;
          startShow();
        }
        drawRecordScene();
        const k = ended
          ? 1
          : hint.crossfade > 0
            ? Math.min(1, Math.max(0, (ct - crossStart) / hint.crossfade))
            : 1;
        const hintAlpha = 1 - k;
        if (hintAlpha > 0.001) {
          compositor.drawHint(v, hintAlpha);
          setRotateHintPreview(hintAlpha);
        }
        if (k >= 1) clearRecordHint();
      }
    } else {
      drawRecordScene();
    }
  }
  requestAnimationFrame(frame);
}
ensureRotateHintLoaded();
requestAnimationFrame(frame);
