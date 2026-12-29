// 文字类共用：小而清晰的点阵粒子（低重叠、低亮度），且不照亮天空、不喷烟雾，避免文字背后泛黄晕
export const TEXT_SHAPE = {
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

export const TEXT_SHELL_A = { launchDur: 0.78, shellColor: '#ffe0a0', boomPower: 0.95, shape: TEXT_SHAPE, light: false, smoke: false };
export const TEXT_SHELL_B = { launchDur: 0.78, shellColor: '#ffd9b0', boomPower: 0.95, shape: TEXT_SHAPE, light: false, smoke: false };
export const THANKS_SHELL = {
  launchDur: 0.78,
  shellColor: '#ffe3b0',
  boomPower: 0.95,
  shape: { ...TEXT_SHAPE, holdEnd: 3.0 },
  light: false,
  smoke: false,
};

export const COUNTDOWN_SHAPE = {
  ...TEXT_SHAPE,
  convergeStart: 0.14,
  convergeDur: 0.58,
  holdEnd: 1.02,
  dissolveDur: 0.45,
  gravity: 1.6,
  driftSpeed: 0.8,
  burstSpeed: [4, 9.5],
};
export const COUNTDOWN_SHELL = { launchDur: 0.74, shellColor: '#ffe3a8', boomPower: 0.85, shape: COUNTDOWN_SHAPE, light: false, smoke: false };

export const SHEEP_SHAPE = {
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
export const SHEEP_SHELL = { launchDur: 0.68, shellColor: '#ffd9e8', boomPower: 0.62, shape: SHEEP_SHAPE };
