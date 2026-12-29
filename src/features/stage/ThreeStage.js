import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createWorld } from './render/world.js';
import { RocketSystem } from './render/fireworks/RocketSystem.js';
import { FireworkSystem } from './render/fireworks/FireworkSystem.js';
import { LAYOUTS } from '../../config/layout.js';
import { recordingStagePixelSize } from '../recording/domain/profiles.js';

export function createStage({ audio, canvasEl, stageEl }) {
  const stageElRef = stageEl || document.getElementById('stage');
  const canvas = canvasEl || document.getElementById('scene');
  const initialPortrait = window.innerHeight > window.innerWidth;
  let layoutKey = initialPortrait ? 'portrait' : 'landscape';
  let layout = LAYOUTS[layoutKey];
  let stageBox = { w: window.innerWidth, h: window.innerHeight };
  const DPR_CAP = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 1.5 : 2;
  const layoutListeners = [];
  const viewportListeners = [];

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

  const world = createWorld(scene);
  const rockets = new RocketSystem(scene);
  const fireworks = new FireworkSystem(scene, rockets, audio, world);
  const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

  function notifyLayout() {
    for (const fn of layoutListeners.slice()) fn(layoutKey, layout);
  }

  function notifyViewport() {
    for (const fn of viewportListeners.slice()) fn(stageBox);
  }

  // 固定比例舞台（横屏 16:9 / 竖屏 9:16）在视口内等比缩放居中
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
    stageElRef.style.width = `${w}px`;
    stageElRef.style.height = `${h}px`;
    stageElRef.style.setProperty('--sw', `${w}px`);
    stageElRef.style.setProperty('--sh', `${h}px`);
    stageElRef.style.setProperty('--sm', `${Math.min(w, h)}px`);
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
    notifyViewport();
  }

  // 画布流录制期间：3D 舞台按 prof.renderScale 倍渲染，编码分辨率固定为档位输出尺寸，CSS 仍铺满舞台
  function applyRecordingStage(prof) {
    const px = recordingStagePixelSize(prof);
    renderer.setPixelRatio(1);
    renderer.setSize(px.width, px.height, false);
    // 画布 CSS 铺满舞台（全屏后视口尺寸可能与窗口不同，不能沿用像素内联宽高）
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    composer.setPixelRatio(1);
    composer.setSize(px.width, px.height);
    camera.aspect = px.baseW / px.baseH;
    camera.updateProjectionMatrix();
    fireworks.setViewport(px.height, TAN_HALF_FOV);
    rockets.setViewport(px.height, TAN_HALF_FOV);
  }

  function restoreAfterRecording(showRunning) {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, DPR_CAP));
    composer.setPixelRatio(renderer.getPixelRatio());
    if (showRunning) updateViewport();
    else syncOrientation();
  }

  function applyLayout(key) {
    layoutKey = key in LAYOUTS ? key : layoutKey;
    layout = LAYOUTS[layoutKey];
    document.documentElement.classList.toggle('portrait', layoutKey === 'portrait');
    stageElRef.style.setProperty('--card-max-w', String(layout.photo.maxW));
    stageElRef.style.setProperty('--card-max-h', String(layout.photo.maxH));
    fireworks.setHorizontalScale(layout.burstXScale);
    notifyLayout();
    updateViewport();
  }

  function syncOrientation() {
    const want = window.innerHeight > window.innerWidth ? 'portrait' : 'landscape';
    if (want !== layoutKey) applyLayout(want);
    else updateViewport();
  }

  function onLayoutChange(fn) {
    layoutListeners.push(fn);
    return () => {
      const i = layoutListeners.indexOf(fn);
      if (i >= 0) layoutListeners.splice(i, 1);
    };
  }

  function onViewportChange(fn) {
    viewportListeners.push(fn);
    return () => {
      const i = viewportListeners.indexOf(fn);
      if (i >= 0) viewportListeners.splice(i, 1);
    };
  }

  return {
    get layoutKey() {
      return layoutKey;
    },
    get layout() {
      return layout;
    },
    get stageBox() {
      return stageBox;
    },
    get canvas() {
      return canvas;
    },
    get renderer() {
      return renderer;
    },
    get fireworks() {
      return fireworks;
    },
    get rockets() {
      return rockets;
    },
    get world() {
      return world;
    },
    get stageEl() {
      return stageElRef;
    },
    layoutStageBox,
    updateViewport,
    applyLayout,
    syncOrientation,
    applyRecordingStage,
    restoreAfterRecording,
    onLayoutChange,
    onViewportChange,
    update(dt, time) {
      rockets.update(dt);
      fireworks.update(dt);
      world.update(time, dt);
    },
    render() {
      composer.render();
    },
  };
}
