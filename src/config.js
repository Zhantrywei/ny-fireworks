// 场景与演出布局参数（世界坐标：海平面 y=0，相机朝 -z 微微仰视看向远处的大桥与城市）
// 画面比例 16:9：下 1/5 海 + 桥，上 4/5 夜空

export const TEXT_STYLE = {
  fontStack: '"YouYuan", "幼圆", "PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif',
  countdown: {
    fontSize: 300,
    strokeWidth: 26,
    targetHeight: 16.5,
    maxWidth: 12,
    maxPoints: 4200,
    stepPx: 4,
    colors: ['#ffffff', '#fff0c0', '#ffd27a'],
  },
  // 第一行：2027（亮金）
  line1: {
    fontSize: 300,
    strokeWidth: 24,
    targetHeight: 7.6,
    maxWidth: 23,
    maxPoints: 5200,
    stepPx: 4,
    colors: ['#fff9e8', '#ffe6b0', '#ffc978', '#ffab52'],
  },
  // 第二行：新年快乐（白金色，参考视频里的高亮白字）
  line2: {
    fontSize: 300,
    strokeWidth: 24,
    targetHeight: 7.6,
    maxWidth: 26,
    maxPoints: 6500,
    stepPx: 4,
    colors: ['#ffffff', '#fff6e4', '#ffe9c8', '#ffd9a8'],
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

// 终章照片烟花的位置与最大尺寸（每次只打一张，居中放大；竖图按高度撑满，横图按宽度撑满）
export const PHOTO_SLOT = { pos: [0, 19.5, -8], maxW: 44, maxH: 28 };

export const PHOTO_OPTS = {
  maxPoints: 28000,
  brightness: 1.08,
  sizeFactor: 1.8,
  jitter: 0.16,
};
