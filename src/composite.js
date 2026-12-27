// 录制合成画布：画布流的视频只包含 canvas，不包含叠加在上面的 DOM 照片卡片，
// 所以每帧把 WebGL 画面画进 2D 合成画布后，再按 .photo-card 的样式/位置/倾斜/缩放/透明度把照片卡片画一遍
const CARD_BG_STOPS = [
  [0, '#fff8e2'],
  [0.36, '#ffd892'],
  [0.68, '#fff3d6'],
  [1, '#ffc880'],
];

function roundRectPath(ctx, x, y, w, h, rx, ry) {
  const r = { x: rx, y: ry };
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, [r, r, r, r]);
}

export class StageCompositor {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { alpha: false });
    // 3D 舞台按 2x 渲染时这里缩小到 1920×1080，高质量重采样让粒子/泛光更细腻
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
  }

  // source：WebGL 画布；cards：photoCards（含 left/top/tilt/img/vis）；cssW/cssH：录制时页面的 CSS 视口尺寸
  draw(source, cards, cssW, cssH) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    ctx.fillStyle = '#02050d';
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(source, 0, 0, W, H);

    const fx = W / cssW;
    const fy = H / cssH;
    for (const card of cards) {
      const vis = card.vis;
      if (!vis || vis.opacity <= 0.001) continue;
      const img = card.img;
      if (!img.complete || !img.naturalWidth || !img.naturalHeight) continue;
      const cache = this.cardCache(card, cssW, cssH, fx, fy);
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0, vis.opacity));
      ctx.translate(card.left * W, card.top * H);
      ctx.rotate((card.tilt * Math.PI) / 180);
      ctx.scale(vis.scale, vis.scale);
      ctx.drawImage(cache.canvas, -cache.cardW / 2 - cache.margin, -cache.cardH / 2 - cache.margin);
      ctx.restore();
    }
  }

  // 同一张照片的卡片内容（渐变金边 + 圆角照片 + 光晕/投影）缓存成离屏画布，换照片时重建
  cardCache(card, cssW, cssH, fx, fy) {
    const img = card.img;
    const src = img.currentSrc || img.src;
    const key = `${src}|${img.naturalWidth}x${img.naturalHeight}|${cssW}x${cssH}|${this.width}x${this.height}`;
    if (card._cache && card._cache.key === key) return card._cache;

    const k = (fx + fy) / 2;
    // img：max-width 33vw / max-height 64vh，按原始宽高比缩小（不放大）
    const maxW = 0.33 * cssW;
    const maxH = 0.64 * cssH;
    const fit = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight);
    const imgW = img.naturalWidth * fit * fx;
    const imgH = img.naturalHeight * fit * fy;

    const padX = 0.0055 * cssH * fx;
    const padY = 0.0055 * cssH * fy;
    const cardW = imgW + 2 * padX;
    const cardH = imgH + 2 * padY;
    const radiusOuterX = 0.026 * cssH * fx;
    const radiusOuterY = 0.026 * cssH * fy;
    const radiusInnerX = 0.0205 * cssH * fx;
    const radiusInnerY = 0.0205 * cssH * fy;

    const margin = Math.ceil(0.1 * this.height);
    const c = document.createElement('canvas');
    c.width = Math.ceil(cardW + 2 * margin);
    c.height = Math.ceil(cardH + 2 * margin);
    const g = c.getContext('2d');
    g.translate(margin, margin);

    // box-shadow（CSS 模糊半径与 canvas shadowBlur 的 σ 定义一致，直接换算）
    const shadowPass = (color, blurCss, offsetYvh) => {
      g.save();
      g.shadowColor = color;
      g.shadowBlur = blurCss * cssH * k;
      g.shadowOffsetY = offsetYvh * cssH * fy;
      g.fillStyle = '#000';
      roundRectPath(g, 0, 0, cardW, cardH, radiusOuterX, radiusOuterY);
      g.fill();
      g.restore();
    };
    shadowPass('rgba(255, 232, 186, 0.6)', 0.018, 0);
    shadowPass('rgba(255, 204, 138, 0.32)', 0.07, 0);
    shadowPass('rgba(0, 0, 0, 0.55)', 0.045, 0.016);

    // 145deg 渐变金边
    const rad = (145 * Math.PI) / 180;
    const dx = Math.sin(rad);
    const dy = -Math.cos(rad);
    const len = Math.abs(cardW * dx) + Math.abs(cardH * dy);
    const cx = cardW / 2;
    const cy = cardH / 2;
    const grad = g.createLinearGradient(cx - (dx * len) / 2, cy - (dy * len) / 2, cx + (dx * len) / 2, cy + (dy * len) / 2);
    for (const [p, col] of CARD_BG_STOPS) grad.addColorStop(p, col);
    roundRectPath(g, 0, 0, cardW, cardH, radiusOuterX, radiusOuterY);
    g.fillStyle = grad;
    g.fill();

    // 圆角照片
    g.save();
    roundRectPath(g, padX, padY, imgW, imgH, radiusInnerX, radiusInnerY);
    g.clip();
    g.drawImage(img, padX, padY, imgW, imgH);
    g.restore();

    card._cache = { key, canvas: c, cardW, cardH, margin };
    return card._cache;
  }
}
