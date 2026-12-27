// 场景与演出布局参数（世界坐标：海平面 y=0，相机朝 -z 微微仰视看向远处的大桥与城市）
// 画面比例 16:9：下 1/5 海 + 桥，上 4/5 夜空

// 文字烟花：优先用笔画清晰的粗体（Noto Sans SC / 微软雅黑），只加很细的圆角描边保持圆润感
export const TEXT_STYLE = {
  fontStack: '"Noto Sans SC", "Microsoft YaHei", "PingFang SC", "SimHei", sans-serif',
  countdown: {
    fontSize: 300,
    fontWeight: 700,
    strokeWidth: 5,
    targetHeight: 16.5,
    maxWidth: 12,
    maxPoints: 6000,
    stepPx: 4,
  },
  // 第一行：2027
  line1: {
    fontSize: 300,
    fontWeight: 700,
    strokeWidth: 5,
    targetHeight: 7.6,
    maxWidth: 23,
    maxPoints: 8000,
    stepPx: 4,
  },
  // 第二行：新年快乐
  line2: {
    fontSize: 300,
    fontWeight: 700,
    strokeWidth: 5,
    targetHeight: 7.6,
    maxWidth: 26,
    maxPoints: 10000,
    stepPx: 4,
  },
  // 终章告别：谢谢观看
  thanks: {
    fontSize: 300,
    fontWeight: 700,
    strokeWidth: 5,
    targetHeight: 7.2,
    maxWidth: 25,
    maxPoints: 8000,
    stepPx: 4,
  },
};

// 文字与小羊烟花配色主题（每次开始/重播随机抽一套且不连续重复）：
// countdown 依次对应 3 / 2 / 1 的单色；line1/line2/thanks 为整句从左到右的渐变色
// sheep 依次对应左 / 中 / 右三只小羊的渐变色
export const TEXT_COLOR_THEMES = [
  {
    name: '红金贺岁',
    countdown: ['#F8F9FA', '#FFD24A', '#FF4757'],
    line1: ['#FFD24A', '#FF4757'],
    line2: ['#FF4757', '#FFD24A'],
    thanks: ['#F8F9FA', '#FFD24A'],
    sheep: [
      ['#FFFDF5', '#FFE9A6', '#FFC53D'],
      ['#FFF6EE', '#FF9E9E', '#FF4757'],
      ['#FFF3F5', '#FFB3C1', '#E63946'],
    ],
  },
  {
    name: '蓝紫星河',
    countdown: ['#F8F9FA', '#4D96FF', '#9B5DE5'],
    line1: ['#4D96FF', '#9B5DE5'],
    line2: ['#FF4757', '#FFD24A'],
    thanks: ['#F8F9FA', '#FFD24A'],
    sheep: [
      ['#F8F9FA', '#A9C9FF', '#4D96FF'],
      ['#F7F3FF', '#CDB2FF', '#9B5DE5'],
      ['#F0F5FF', '#A7B8FF', '#3A86FF'],
    ],
  },
  {
    name: '宝石多彩',
    countdown: ['#FFC53D', '#52D273', '#FF4757'],
    line1: ['#52D273', '#4D96FF'],
    line2: ['#FF4757', '#FFD24A'],
    thanks: ['#F8F9FA', '#FFD24A'],
    sheep: [
      ['#F4FFF7', '#B3F0C4', '#52D273'],
      ['#FFF9E8', '#FFE08A', '#FFC53D'],
      ['#F2F8FF', '#A9D1FF', '#3A86FF'],
    ],
  },
];

export const POS = {
  digit: [0, 19.3, -12],
  line1: [0, 22.8, -12],
  line2: [0, 14.0, -12],
  thanks: [0, 19.5, -12],
};

export const SHEEP = {
  pattern: { maxPoints: 4200, stepPx: 4 },
  // 三只小羊：各自配色 / 大小 / 高低位置（中间那只最大，右边稍低）
  variants: [
    { colors: ['#fffaf0', '#ffe3c2', '#ffc08a'], targetHeight: 8.4, maxWidth: 8.6, pos: [-13.4, 16.6, -9] },
    { colors: ['#fff6d8', '#ffd27a', '#ffab52'], targetHeight: 9.6, maxWidth: 9.8, pos: [0, 19.4, -11] },
    { colors: ['#fff0f8', '#ffc6e0', '#ff9cc8'], targetHeight: 8.0, maxWidth: 8.2, pos: [13.4, 15.2, -8] },
  ],
  bounceAmp: 2.6,
  omega: 3.4,
  phases: [0, 0.7, 1.4],
};

// 人群倒计时人声（public/audio/crowd_*.wav）：作为同步 BGM 整段播放，烟花发射/爆炸音效保持不变
// cues 为音频内的人声时间节点（秒，按波形能量包络测得）：三(0.68) 二(2.00) 一(3.25) 新年快乐(4.18)，之后欢呼到约 8.9s
export const CROWD_BGM = {
  startAt: 0.8, // 相对点击“开始”的播放时刻
  cues: { three: 0.68, two: 2.0, one: 3.25, happy: 4.18 },
};

// 发射到图案成形所需时长（秒），需与 main.js 中 COUNTDOWN_SHELL / TEXT_SHELL 的 launchDur 及 SHAPE 的 converge 参数一致
const DIGIT_LAUNCH_DUR = 0.74;
const TEXT_LAUNCH_DUR = 0.78;
const TEXT_CONVERGE_DUR = 0.16 + 0.82; // convergeStart + convergeDur
// 数字起爆比人声喊出该数字早 0.55s：成形（起爆后约 0.72~0.86s）正好落在喊声最响处，消散在下一声喊出之前
const DIGIT_BOOM_EARLY = 0.55;
// “2027 / 新年快乐” 分别在人群喊出“新年快乐”后 0.13s / 0.53s 完全成形（落在喊词与欢呼峰值上）
const LINE1_FORM_AFTER_HAPPY = 0.13;
const LINE2_FORM_AFTER_HAPPY = 0.53;

const round2 = (n) => Math.round(n * 100) / 100;
const { startAt: CROWD_START, cues: CUE } = CROWD_BGM;
const countdownLaunches = [CUE.three, CUE.two, CUE.one].map((t) =>
  round2(CROWD_START + t - DIGIT_BOOM_EARLY - DIGIT_LAUNCH_DUR),
);
const textLaunch = (formAfterHappy) =>
  round2(CROWD_START + CUE.happy + formAfterHappy - TEXT_LAUNCH_DUR - TEXT_CONVERGE_DUR);
const line1Launch = textLaunch(LINE1_FORM_AFTER_HAPPY);
const line2Launch = textLaunch(LINE2_FORM_AFTER_HAPPY);
const sheepStart = round2(line2Launch + 4.6);
const cometLaunch = round2(sheepStart + 5.2);

// 时间轴（相对点击“开始”的秒数，均为烟花弹发射时刻；倒计时与祝福语由 CROWD_BGM 的人声节点反推）
export const TIMELINE = {
  countdownLaunches, // 0.19 / 1.51 / 2.76
  line1Launch, // 3.35
  line2Launch, // 3.75
  sheepLaunches: [sheepStart, round2(sheepStart + 0.13), round2(sheepStart + 0.26)], // 8.35 / 8.48 / 8.61
  cometLaunch, // 13.55
  finaleLaunch: round2(cometLaunch + 2.25), // 15.8
  finaleStagger: 4.1, // 相邻两张照片的发射间隔
  finaleClosingDelay: 4.9, // 最后一张照片发射后多久开始收尾齐放
  finaleThanksDelay: 7.0, // 最后一张照片发射后多久发射“谢谢观看”文字烟花（收尾齐放之后）
  finaleReplayDelay: 13.5, // 最后一张照片发射后多久出现重播按钮（等“谢谢观看”消散后再出现）
};

// 背景音乐（public/audio/bgm*.mp3，取第一个）：点击开始后与音效、人声一起播放；出现「再看一次」时淡出，重播从头开始
export const BGM = {
  volume: 0.42,
  fadeIn: 1.2,
  fadeOut: 1.5,
};

// 录屏结尾：停在最后一帧渐暗到黑屏的时长（秒）与全黑保持时长（秒，确保末尾编码进黑帧）；duration 设为 0 关闭
export const RECORD_FADE = {
  duration: 1.5,
  holdBlack: 0.2,
};

// 节拍烟花：跟随 src/beats.json 的拍点发射，发射提前 launchDur 秒让爆开时刻落在拍点上（每拍都打，强拍每 4 拍加大）
export const BEAT_FIREWORKS = {
  enabled: true,
  strong: {
    types: ['grand', 'dahlia', 'willow', 'peony'],
    palettes: ['gold', 'pink', 'violet', 'blue', 'white', 'magenta'],
    power: 0.95,
    scale: 1.28, // 爆开半径放大，强拍明显比普通拍大一圈
    launchDur: 0.82,
    x: [34, 46], // 世界坐标范围 [min, max]，左右交替
    y: [28, 37],
    z: [-89, -80],
  },
  normal: {
    types: ['peony', 'glitter', 'cascade', 'dahlia', 'peony', 'glitter'],
    power: 0.64,
    scale: 0.86,
    launchDur: 0.72,
    x: [32, 50],
    y: [20, 33],
    z: [-88, -74],
  },
  closingAvoidBefore: 0.3, // 收尾齐放前多久停止节拍烟花
  closingAvoidAfter: 2.2, // 收尾齐放后多久恢复
  thanksQuietBefore: 0.5, // “谢谢观看”发射前多久停止节拍烟花（之后留给文字烟花直到重播）
  endMargin: 0.2, // 出现「再看一次」前留白
};

// 终章依次打几张照片：0 表示 public/photos 里的照片全部打完；也可填 1 / 2 / 3 限制数量
export const FINALE_PHOTO_COUNT = 0;

// 终章照片顺序：'name' 按文件名自然排序（P-1、P-2、…、P-16）；'random' 每次播放/重播随机洗牌
export const FINALE_PHOTO_ORDER = 'name';

// 终章照片：横屏左右两张并排、竖屏上下两张堆叠；带轻微倾斜（位置/尺寸/烟花坐标见下方 LAYOUTS）
export const PHOTO_SLOTS = [
  { pos: [-14, 19.5, -8] },
  { pos: [14, 19.5, -8] },
];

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

// 照片弹出时的烟花：金色大花在相框后方炸开；sideDelay 为同屏第二张照片比第一张晚发射的秒数（横屏先左后右，竖屏先上后下）
export const PHOTO_REVEAL = { type: 'grand', palette: 'gold', power: 1.0, launchDur: 0.85, sideDelay: 0.55 };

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
      solo: null, // 单张时是否居中（横屏保持靠左）
      slots: [
        [-14, 19.5, -8],
        [14, 19.5, -8],
      ],
      soloSlot: null,
      fallbackShells: [
        [-15, 20, -11],
        [0, 22.5, -14],
        [15, 17, -5],
      ],
      maxW: 0.33,
      maxH: 0.64,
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
      thanks: { ...TEXT_STYLE.thanks, targetHeight: 6.0, maxWidth: 17.2 },
    },
    pos: {
      digit: [0, 19.5, -12],
      line1: [0, 23.0, -12],
      line2: [0, 14.6, -12],
      thanks: [0, 19.5, -12],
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
      revealScale: 1,
    },
    beat: BEAT_FIREWORKS,
    ambientMax: 7,
    closingAmbientMax: 9,
    thanksAmbientMax: 2,
    postAmbientMax: 5,
  },
};
