import { TEXT_STYLE, POS, SHEEP, BEAT_FIREWORKS } from './show.js';

// 照片卡片样式比例（相对舞台短边，CSS 与录制合成画布共用，保证预览与成片一致）
export const PHOTO_CARD_STYLE = {
  pad: 0.0055,
  radiusOuter: 0.026,
  radiusInner: 0.0205,
  shadowGlow: 0.018,
  shadowWide: 0.07,
  shadowDark: 0.045,
  shadowOffset: 0.016,
};

// 横屏 / 竖屏两套演出布局：按打开时的屏幕方向自动选择（竖屏额外有 9:16 舞台与竖屏录制档位）
export const LAYOUTS = {
  landscape: {
    key: 'landscape',
    stageAspect: 16 / 9,
    burstXScale: 1, // 非文字/照片烟花横向坐标缩放（竖屏收窄到画面中间）
    textStyle: TEXT_STYLE,
    pos: POS,
    sheep: SHEEP,
    photo: {
      cards: [
        { left: 0.295, top: 0.39, tilt: -5 },
        { left: 0.705, top: 0.41, tilt: 5 },
      ],
      solo: { left: 0.5, top: 0.42, tilt: 0 }, // 单张时居中展示，位置与居中烟花坐标对应
      slots: [
        [-14, 19.5, -8],
        [14, 19.5, -8],
      ],
      soloSlot: [0, 19.5, -8],
      fallbackShells: [
        [-15, 20, -11],
        [0, 22.5, -14],
        [15, 17, -5],
      ],
      maxW: 0.33,
      maxH: 0.64,
      soloMaxW: 0.46, // 单人/单张时允许更大的边界
      soloMaxH: 0.68,
      revealScale: 1,
    },
    beat: BEAT_FIREWORKS,
    ambientMax: 10,
    closingAmbientMax: 12,
    thanksAmbientMax: 3,
    postAmbientMax: 6,
  },
  portrait: {
    key: 'portrait',
    stageAspect: 9 / 16,
    burstXScale: 0.24,
    textStyle: {
      ...TEXT_STYLE,
      countdown: { ...TEXT_STYLE.countdown, targetHeight: 16.0, maxWidth: 11.0 },
      line1: { ...TEXT_STYLE.line1, targetHeight: 6.2, maxWidth: 17.2 },
      line2: { ...TEXT_STYLE.line2, targetHeight: 6.0, maxWidth: 17.2 },
    },
    pos: {
      digit: [0, 19.5, -12],
      line1: [0, 23.0, -12],
      line2: [0, 14.6, -12],
    },
    sheep: {
      ...SHEEP,
      variants: [
        { ...SHEEP.variants[0], targetHeight: 6.0, maxWidth: 6.2, pos: [-5.0, 12.8, -9] },
        { ...SHEEP.variants[1], targetHeight: 7.4, maxWidth: 7.6, pos: [0, 21.5, -11] },
        { ...SHEEP.variants[2], targetHeight: 5.9, maxWidth: 6.1, pos: [5.0, 12.6, -8] },
      ],
    },
    photo: {
      cards: [
        { left: 0.5, top: 0.265, tilt: -3 },
        { left: 0.5, top: 0.735, tilt: 3 },
      ],
      solo: { left: 0.5, top: 0.5, tilt: 0 },
      slots: [
        [0, 23.5, -8],
        [0, 8.0, -8],
      ],
      soloSlot: [0, 14, -8],
      fallbackShells: [
        [0, 25, -12],
        [0, 15, -10],
        [0, 20, -15],
      ],
      maxW: 0.78,
      maxH: 0.38,
      soloMaxW: 0.86,
      soloMaxH: 0.52,
      revealScale: 1,
    },
    beat: BEAT_FIREWORKS,
    ambientMax: 7,
    closingAmbientMax: 9,
    thanksAmbientMax: 2,
    postAmbientMax: 5,
  },
};
