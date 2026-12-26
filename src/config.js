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

// 时间轴（相对点击“开始”的秒数，均为烟花弹发射时刻）
export const TIMELINE = {
  countdownLaunches: [0.55, 1.8, 3.05],
  line1Launch: 5.15,
  line2Launch: 5.55,
  sheepLaunches: [10.15, 10.28, 10.41],
  cometLaunch: 15.35,
  finaleLaunch: 17.6,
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
