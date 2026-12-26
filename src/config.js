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
    colors: ['#ffffff', '#fff8ec', '#ffefd8'],
  },
  // 第一行：2027（暖白微金）
  line1: {
    fontSize: 300,
    fontWeight: 700,
    strokeWidth: 5,
    targetHeight: 7.6,
    maxWidth: 23,
    maxPoints: 8000,
    stepPx: 4,
    colors: ['#fffdf7', '#fff5e2', '#ffeacb', '#ffe0b6'],
  },
  // 第二行：新年快乐（高亮白字）
  line2: {
    fontSize: 300,
    fontWeight: 700,
    strokeWidth: 5,
    targetHeight: 7.6,
    maxWidth: 26,
    maxPoints: 10000,
    stepPx: 4,
    colors: ['#ffffff', '#fffaf2', '#fff3e2', '#ffeedc'],
  },
};

export const POS = {
  digit: [0, 19.3, -12],
  line1: [0, 22.8, -12],
  line2: [0, 14.0, -12],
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
  finaleReplayDelay: 9.0, // 最后一张照片发射后多久出现重播按钮
};

// 终章依次打几张照片：0 表示 public/photos 里的照片全部打完；也可填 1 / 2 / 3 限制数量
export const FINALE_PHOTO_COUNT = 0;

// 终章照片：每屏左右两张并排、带轻微倾斜（CSS 卡片位置/角度见 style.css 的 .photo-card.left / .right）
export const PHOTO_SLOTS = [
  { pos: [-14, 19.5, -8] },
  { pos: [14, 19.5, -8] },
];

// 照片弹出时的烟花：金色大花在相框后方炸开；sideDelay 为同屏右侧照片比左侧晚发射的秒数（左右轮流打）
export const PHOTO_REVEAL = { type: 'grand', palette: 'gold', power: 1.0, launchDur: 0.85, sideDelay: 0.55 };
