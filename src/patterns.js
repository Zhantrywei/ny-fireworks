import * as THREE from 'three';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const srgbToLinear = (v) => {
  v /= 255;
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
};

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image load failed: ${url}`));
    img.src = url;
  });
}

// 把所有粒子染成从左到右的渐变色（线性空间），少量粒子偏白做闪光
export function gradientColors(stops, { sparkle = 0.07 } = {}) {
  const lin = stops.map((h) => {
    const c = new THREE.Color(h);
    return [c.r, c.g, c.b];
  });
  return (t, _tv, rand) => {
    let r, g, b;
    if (lin.length === 1) {
      [r, g, b] = lin[0];
    } else {
      const s = Math.min(Math.max(t, 0), 1) * (lin.length - 1);
      const i = Math.min(Math.floor(s), lin.length - 2);
      const f = s - i;
      r = lin[i][0] + (lin[i + 1][0] - lin[i][0]) * f;
      g = lin[i][1] + (lin[i + 1][1] - lin[i][1]) * f;
      b = lin[i][2] + (lin[i + 1][2] - lin[i][2]) * f;
    }
    const br = 0.9 + 0.25 * rand();
    r *= br;
    g *= br;
    b *= br;
    if (rand() < sparkle) {
      const k = 0.45 + 0.4 * rand();
      r += (1 - r) * k;
      g += (1 - g) * k;
      b += (1 - b) * k;
    }
    return [r, g, b];
  };
}

// 采样离屏 Canvas 上的不透明像素 → 粒子目标点 + 颜色
export function sampleSpriteCanvas(
  canvas,
  {
    targetHeight,
    maxWidth = Infinity,
    stepPx = 4,
    maxPoints = 7000,
    alphaMin = 96,
    colorFn = null,
    brightness = 1,
    jitter = 0.35,
    seed = 2027,
  },
) {
  const W = canvas.width;
  const H = canvas.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const data = ctx.getImageData(0, 0, W, H).data;
  const rand = mulberry32(seed);

  let minX = W, maxX = -1, minY = H, maxY = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > alphaMin) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < minX) return null;

  const inkW = maxX - minX + 1;
  const inkH = maxY - minY + 1;
  let scale = targetHeight / inkH;
  if (inkW * scale > maxWidth) scale = maxWidth / inkW;
  const cxf = (minX + maxX) / 2;
  const cyf = (minY + maxY) / 2;

  let step = Math.max(1, Math.round(stepPx));
  for (let attempt = 0; attempt < 5; attempt++) {
    const pts = [];
    const cols = [];
    const cell = step * scale;
    for (let y = minY; y <= maxY; y += step) {
      for (let x = minX; x <= maxX; x += step) {
        const idx = ((y | 0) * W + (x | 0)) * 4;
        if (data[idx + 3] < alphaMin) continue;
        pts.push(
          (x + 0.5 - cxf) * scale + (rand() - 0.5) * cell * jitter,
          (cyf - y - 0.5) * scale + (rand() - 0.5) * cell * jitter,
          (rand() - 0.5) * cell * 0.8,
        );
        if (colorFn) {
          const c = colorFn((x - minX) / Math.max(1, inkW - 1), (y - minY) / Math.max(1, inkH - 1), rand);
          cols.push(c[0], c[1], c[2]);
        } else {
          const br = brightness * (0.88 + 0.24 * rand());
          cols.push(
            srgbToLinear(data[idx]) * br,
            srgbToLinear(data[idx + 1]) * br,
            srgbToLinear(data[idx + 2]) * br,
          );
        }
      }
    }
    const n = pts.length / 3;
    if (n <= maxPoints || step >= 16) {
      return {
        positions: new Float32Array(pts),
        colors: new Float32Array(cols),
        count: n,
        cellWorld: cell,
      };
    }
    step = Math.max(step + 1, Math.ceil(step * Math.sqrt(n / maxPoints)));
  }
  return null;
}

// 圆润可爱的文字烟花：加粗描边（round join/cap）让字形胖乎乎
export function makeTextPattern(
  text,
  {
    fontSize = 300,
    strokeWidth = 22,
    targetHeight = 5.2,
    maxWidth = 16,
    maxPoints = 6000,
    stepPx = 4,
    colors = ['#fff3c4', '#ffd166'],
    fontStack = '"YouYuan", "幼圆", "PingFang SC", "Microsoft YaHei", sans-serif',
    seed = 2027,
  } = {},
) {
  const font = `900 ${fontSize}px ${fontStack}`;
  const probe = makeCanvas(8, 8).getContext('2d');
  probe.font = font;
  const measured = Math.ceil(probe.measureText(text).width);

  const pad = strokeWidth + 34;
  const W = measured + pad * 2;
  const H = Math.ceil(fontSize * 1.35) + pad * 2;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = '#ffffff';
  ctx.strokeText(text, W / 2, H / 2);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, W / 2, H / 2);

  return sampleSpriteCanvas(canvas, {
    targetHeight,
    maxWidth,
    stepPx,
    maxPoints,
    alphaMin: 90,
    jitter: 0.42,
    colorFn: gradientColors(colors),
    seed,
  });
}

// 简笔卡通跃起小羊（白色线稿蒙版：云朵羊毛身体 + 卷角 + 闭眼微笑 + 奔跑四肢 + 铃铛）
export function drawSheepCanvas(size = 512) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  ctx.scale(size / 512, size / 512);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const fillCircle = (x, y, r) => {
    if (r <= 0.4) return;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  };
  const fillEllipse = (x, y, rx, ry, rot = 0) => {
    if (rx <= 0.4 || ry <= 0.4) return;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.fill();
  };
  const strokeEllipse = (x, y, rx, ry, rot, lw) => {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
    ctx.stroke();
  };
  // 圆圈并集 → 只保留外轮廓（先填满，再挖掉内圈）
  const ringCloud = (bumps, lw, core = null) => {
    ctx.fillStyle = '#fff';
    ctx.globalCompositeOperation = 'source-over';
    for (const [x, y, r] of bumps) fillCircle(x, y, r);
    if (core) fillEllipse(core[0], core[1], core[2], core[3]);
    ctx.globalCompositeOperation = 'destination-out';
    for (const [x, y, r] of bumps) fillCircle(x, y, r - lw);
    if (core) fillEllipse(core[0], core[1], core[2], core[3]);
    ctx.globalCompositeOperation = 'source-over';
  };
  // 圆头线条 + 空心描边肢体（沿二次贝塞尔采样）
  const ringLimb = (p0, c, p1, r, lw) => {
    const pts = [];
    const len = Math.hypot(c[0] - p0[0], c[1] - p0[1]) + Math.hypot(p1[0] - c[0], p1[1] - c[1]);
    const steps = Math.max(4, Math.ceil(len / 5));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = (1 - t) * (1 - t);
      const b = 2 * (1 - t) * t;
      const d = t * t;
      pts.push([a * p0[0] + b * c[0] + d * p1[0], a * p0[1] + b * c[1] + d * p1[1]]);
    }
    ctx.fillStyle = '#fff';
    ctx.globalCompositeOperation = 'source-over';
    for (const [x, y] of pts) fillCircle(x, y, r);
    // 小蹄子
    fillCircle(pts[pts.length - 1][0], pts[pts.length - 1][1], r + 2.5);
    ctx.globalCompositeOperation = 'destination-out';
    for (const [x, y] of pts) fillCircle(x, y, r - lw);
    fillCircle(pts[pts.length - 1][0], pts[pts.length - 1][1], r + 2.5 - lw);
    ctx.globalCompositeOperation = 'source-over';
  };

  ctx.save();
  ctx.translate(236, 308);
  ctx.rotate(-0.16);

  const LW = 14;

  // 1. 四肢（远侧两条先画，近侧后画）
  ringLimb([56, 16], [102, 42], [146, 2], 15, 13);
  ringLimb([-56, 20], [-110, 48], [-154, 22], 15, 13);
  ringLimb([72, 36], [122, 68], [170, 38], 15, 13);
  ringLimb([-76, 46], [-132, 76], [-178, 54], 15, 13);

  // 2. 小尾巴绒球
  ringCloud(
    [
      [-156, -60, 22],
      [-174, -44, 18],
      [-150, -38, 18],
      [-166, -80, 16],
    ],
    13,
  );

  // 3. 云朵羊毛身体
  const bodyBumps = [];
  const N = 14;
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2;
    bodyBumps.push([Math.cos(a) * 112, Math.sin(a) * 84, 32]);
  }
  ringCloud(bodyBumps, LW, [0, 0, 110, 81]);

  // 4. 头顶羊毛卷（在头部轮廓之前画，后面会被头部挖掉内侧）
  ringCloud(
    [
      [48, -134, 22],
      [72, -151, 25],
      [102, -160, 26],
      [130, -150, 23],
      [150, -131, 19],
    ],
    LW,
  );

  // 5. 头部轮廓（先挖掉周围线条，再画外圈）
  ctx.globalCompositeOperation = 'destination-out';
  fillEllipse(100, -104, 64, 61);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#fff';
  fillEllipse(100, -104, 58, 55);
  ctx.globalCompositeOperation = 'destination-out';
  fillEllipse(100, -104, 44, 41);
  ctx.globalCompositeOperation = 'source-over';

  // 6. 卷角（螺旋线）
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 13;
  ctx.beginPath();
  const hx = 34;
  const hy = -116;
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const ang = 0.7 + t * Math.PI * 3.3;
    const rr = 29 * (1 - 0.82 * t);
    const x = hx + Math.cos(ang) * rr;
    const y = hy + Math.sin(ang) * rr;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // 7. 耳朵
  strokeEllipse(152, -132, 26, 13, 0.55, 12);

  // 8. 表情：闭眼微笑 + 腮红 + 鼻子 + 嘴巴
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(116, -106, 15, Math.PI + 0.45, Math.PI * 2 - 0.45);
  ctx.stroke();
  ctx.fillStyle = '#fff';
  fillEllipse(126, -78, 12, 6.5, -0.15);
  fillEllipse(148, -96, 5.5, 4.5, 0);
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(150, -90);
  ctx.lineTo(150, -84);
  ctx.moveTo(138, -80);
  ctx.quadraticCurveTo(145, -69, 152, -79);
  ctx.stroke();

  // 9. 项圈与铃铛
  ctx.lineWidth = 12;
  ctx.beginPath();
  ctx.moveTo(56, -60);
  ctx.quadraticCurveTo(92, -36, 132, -44);
  ctx.stroke();
  ctx.globalCompositeOperation = 'destination-out';
  fillCircle(104, -30, 21);
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = '#fff';
  fillCircle(104, -28, 16);
  ctx.globalCompositeOperation = 'destination-out';
  fillCircle(104, -28, 6.5);
  ctx.globalCompositeOperation = 'source-over';
  fillCircle(104, -12, 4.5);

  ctx.restore();

  return canvas;
}

export function makeSheepPattern({
  targetHeight = 7.2,
  maxWidth = 7.4,
  maxPoints = 4200,
  stepPx = 4,
  colors = ['#fffaf0', '#ffe3c2', '#ffc08a'],
} = {}) {
  const canvas = drawSheepCanvas(512);
  return sampleSpriteCanvas(canvas, {
    targetHeight,
    maxWidth,
    stepPx,
    maxPoints,
    alphaMin: 110,
    jitter: 0.18,
    colorFn: gradientColors(colors, { sparkle: 0.1 }),
    seed: 2027,
  });
}

// 照片 → 彩色粒子点阵（保持原色；坐标抖动小、亮度噪点低，保证画面清晰）
export function makePhotoPattern(
  img,
  {
    maxW = 13.5,
    maxH = 10.8,
    maxPoints = 28000,
    brightness = 1,
    jitter = 0.16,
    zJitter = 0.08,
    lumaMin = 10,
    fadeEnd = 50,
    autoExposure = true,
    targetMean = 0.38,
    minGamma = 0.52,
    maxGamma = 1.8,
    knee = 0.27,
    kneeSoft = 2.6,
  } = {},
) {
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  const aspect = srcW / srcH;

  let worldW = maxW;
  let worldH = worldW / aspect;
  if (worldH > maxH) {
    worldH = maxH;
    worldW = worldH * aspect;
  }

  const cols = Math.max(20, Math.round(Math.sqrt(maxPoints * aspect)));
  const rows = Math.max(20, Math.round(cols / aspect));
  const canvas = makeCanvas(cols, rows);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, cols, rows);
  const data = ctx.getImageData(0, 0, cols, rows).data;

  // 自动曝光（Gamma）：暗调照片提亮暗部与主体，高亮照片稍压，不剪掉高光也不改色相
  const lut = new Float32Array(256);
  let gamma = 1;
  if (autoExposure) {
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    const meanSrgb = sum / Math.max(1, cols * rows * 255);
    gamma = Math.min(maxGamma, Math.max(minGamma, Math.log(targetMean) / Math.log(Math.max(meanSrgb, 0.01))));
  }
  for (let i = 0; i < 256; i++) {
    let v = srgbToLinear(255 * Math.pow(i / 255, gamma));
    // 高光肩部压缩：保留亮部细节，避免整块白色被泛光糊掉
    if (v > knee) v = knee + (v - knee) / (1 + (v - knee) * kneeSoft);
    lut[i] = v;
  }

  const rand = mulberry32(77);
  const pts = [];
  const colors = [];
  const alphas = [];
  const cellW = worldW / cols;
  const cellH = worldH / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const idx = (y * cols + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma < lumaMin) continue;
      const k = Math.min(1, (luma - lumaMin) / Math.max(1, fadeEnd - lumaMin));
      alphas.push(k * k * (3 - 2 * k));
      pts.push(
        ((x + 0.5) / cols - 0.5) * worldW + (rand() - 0.5) * cellW * jitter,
        (0.5 - (y + 0.5) / rows) * worldH + (rand() - 0.5) * cellH * jitter,
        (rand() - 0.5) * zJitter,
      );
      const br = brightness * (0.94 + 0.12 * rand());
      colors.push(lut[r] * br, lut[g] * br, lut[b] * br);
    }
  }
  return {
    positions: new Float32Array(pts),
    colors: new Float32Array(colors),
    alphas: new Float32Array(alphas),
    count: pts.length / 3,
    cellWorld: (cellW + cellH) * 0.5,
    worldW,
    worldH,
  };
}
