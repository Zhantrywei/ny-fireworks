import * as THREE from 'three';
import {
  TIMELINE,
  FINALE_SCHEDULE,
  FINALE_PHOTO_COUNT,
  FINALE_PHOTO_ORDER,
  PHOTO_REVEAL,
  CROWD_BGM,
  BGM,
  AMBIENT_PALETTE,
} from '../../../config/show.js';
import { PHOTO_CARD_STYLE } from '../../../config/layout.js';
import { RECORD_FADE } from '../../../config/recording.js';
import { buildFinaleSchedule, selectFinalePhotos } from '../domain/finaleSchedule.js';
import { buildBeatPlan } from '../domain/beatPlan.js';
import {
  COUNTDOWN_SHELL,
  TEXT_SHELL_A,
  TEXT_SHELL_B,
  THANKS_SHELL,
  SHEEP_SHELL,
  SHEEP_SHAPE,
} from '../domain/shells.js';

const v3 = (p) => new THREE.Vector3(p[0], p[1], p[2]);

export function createShowController({
  stage,
  audio,
  toast,
  replayActions,
  mediaLibrary,
  patternsStore,
  getRecording = () => null,
}) {
  const fireworks = stage.fireworks;
  const rockets = stage.rockets;

  for (const [name, value] of Object.entries({
    '--card-pad': PHOTO_CARD_STYLE.pad,
    '--card-radius-outer': PHOTO_CARD_STYLE.radiusOuter,
    '--card-radius-inner': PHOTO_CARD_STYLE.radiusInner,
    '--card-shadow-glow': PHOTO_CARD_STYLE.shadowGlow,
    '--card-shadow-wide': PHOTO_CARD_STYLE.shadowWide,
    '--card-shadow-dark': PHOTO_CARD_STYLE.shadowDark,
    '--card-shadow-offset': PHOTO_CARD_STYLE.shadowOffset,
  })) {
    stage.stageEl.style.setProperty(name, String(value));
  }

  let events = [];
  let eventIdx = 0;
  let showT = 0;
  let showAnchored = false;
  let showRunning = false;
  let sheepList = [];
  let beatPlan = [];
  let beatNext = 0;

  // ---------- 终章照片卡片（真实图片 + 圆角金边，DOM 叠加在画布上；横屏左右并排 / 竖屏上下堆叠） ----------
  const photoCards = [
    { el: document.getElementById('photoCard0'), img: document.getElementById('photoImg0'), tilt: -5, left: 0.295, top: 0.39, state: null, vis: null, item: null, metrics: null },
    { el: document.getElementById('photoCard1'), img: document.getElementById('photoImg1'), tilt: 5, left: 0.705, top: 0.41, state: null, vis: null, item: null, metrics: null },
  ];

  function setCardPlacement(card, spec) {
    card.left = spec.left;
    card.top = spec.top;
    card.tilt = spec.tilt;
    card.el.style.left = `${spec.left * 100}%`;
    card.el.style.top = `${spec.top * 100}%`;
    card.el.style.setProperty('--tilt', `${spec.tilt}deg`);
  }

  function cardSpec(i, solo) {
    const layout = stage.layout;
    return solo && layout.photo.solo ? layout.photo.solo : layout.photo.cards[i];
  }

  function cardMetrics(solo) {
    const p = stage.layout.photo;
    if (!solo) return { maxW: p.maxW, maxH: p.maxH };
    return { maxW: p.soloMaxW ?? p.maxW, maxH: p.soloMaxH ?? p.maxH };
  }

  // 卡片按图片自身方向 contain 适配边界（不裁切、不变形，允许小图放大）；DOM 与 composite 录制用同一套比例
  function sizeCardImage(c, item, metrics) {
    const box = stage.stageBox;
    if (!item || !item.width || !item.height || !box.w || !box.h) return;
    const fit = Math.min((metrics.maxW * box.w) / item.width, (metrics.maxH * box.h) / item.height);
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
    const layout = stage.layout;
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

  stage.onLayoutChange((key, layout) => {
    photoCards.forEach((card, i) => setCardPlacement(card, layout.photo.cards[i]));
  });
  stage.onViewportChange(refreshPhotoCardSizes);

  const pickPalette = () => AMBIENT_PALETTE[(Math.random() * AMBIENT_PALETTE.length) | 0];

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
    const L = stage.layout;
    const photoItems = mediaLibrary.getPhotos();
    if (!photoItems.length) {
      toast.show('请先上传至少 1 张照片', 3600);
      return;
    }
    patternsStore.pickThemePatterns();
    const patterns = patternsStore.getPatterns();
    const sheepPatterns = patternsStore.getSheepPatterns();
    const currentTheme = patternsStore.getCurrentTheme();
    replayActions.hide();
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
    const picks = selectFinalePhotos(photoItems, {
      maxCount: FINALE_PHOTO_COUNT,
      order: FINALE_PHOTO_ORDER,
      rng: Math.random,
    });
    const count = picks.length;
    if (count === 0) {
      toast.show('请先上传至少 1 张照片', 3600);
      return;
    }
    const activeBeats = mediaLibrary.getActiveBeats();
    const builtinBeats = mediaLibrary.getState().builtinBeats;
    const bgmDuration =
      audio.bgmDuration() || activeBeats?.duration_sec || builtinBeats.duration_sec || FINALE_SCHEDULE.targetDuration;
    const sched = buildFinaleSchedule(count, bgmDuration);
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
    beatPlan = buildBeatPlan({
      beats: activeBeats,
      beatCfg: L.beat,
      burstXScale: L.burstXScale,
      showEnd: replayAt,
      closingAt: C,
      thanksAt: thanksT,
      rng: Math.random,
      palette: AMBIENT_PALETTE,
    });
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
      replayActions.show();
      const recording = getRecording();
      if (recording) recording.stopRecorder();
      fireworks.maxAmbient = L.postAmbientMax;
      fireworks.setAmbientInterval(1.2, 2.6);
      if (beatMode) fireworks.setAmbientEnabled(true);
    };
    at(replayAt, () => {
      const recording = getRecording();
      if (recording && recording.isActive() && recording.canFade() && RECORD_FADE.duration > 0) {
        // 录屏结尾：冻结最后一帧渐暗到黑屏，保持黑帧后再停止录制并显示重播
        recording.startFade(finishEnding);
        // 音乐淡出覆盖渐暗 + 黑屏保持全程，避免黑屏帧里音乐先停
        audio.fadeOutBgm(RECORD_FADE.duration + RECORD_FADE.holdBlack);
      } else {
        finishEnding();
        audio.fadeOutBgm(BGM.fadeOut);
      }
    });

    events.sort((a, b) => a.t - b.t);
  }

  // 录屏被后台打断时的演出清场：停止声音、清空烟花与照片卡片并回到重播入口
  function abortToReplay() {
    showRunning = false;
    showAnchored = false;
    events = [];
    eventIdx = 0;
    beatPlan = [];
    beatNext = 0;
    sheepList = [];
    audio.stopBgm();
    audio.stopCrowd();
    rockets.clear();
    fireworks.clearShapes();
    fireworks.clearSmoke();
    resetPhotoCards();
    replayActions.show();
    const L = stage.layout;
    fireworks.maxAmbient = L.postAmbientMax;
    fireworks.setAmbientEnabled(true);
    fireworks.setAmbientInterval(1.2, 2.6);
  }

  function update(dt) {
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
  }

  function updateVisuals(dt) {
    updatePhotoCards(dt);

    // 小羊蹦跳：起跳拉伸、落地压扁
    const sheepCfg = stage.layout.sheep;
    for (const s of sheepList) {
      if (!s.fw.alive) continue;
      const t = s.fw.time;
      const b = Math.abs(Math.sin(sheepCfg.omega * t + s.phase));
      s.fw.uniforms.uBounce.value = b * sheepCfg.bounceAmp;
      const sy = 0.88 + 0.17 * b;
      s.fw.uniforms.uScale.value.set(1 + (1 - sy) * 0.75, sy, 1);
    }
  }

  return {
    startShow,
    abortToReplay,
    update,
    updateVisuals,
    getPhotoCards: () => photoCards,
    refreshPhotoCardSizes,
    resetPhotoCards,
    isRunning: () => showRunning,
  };
}
