// 录制合成画布：画布流的视频只包含 canvas，不包含叠加在上面的 DOM 照片卡片，
// 所以每帧把 WebGL 画面画进 2D 合成画布后，再按 .photo-card 的样式/位置/倾斜/缩放/透明度把照片卡片画一遍
import { PHOTO_CARD_STYLE } from '../../../config/layout.js';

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
    this.fadeSnap = null;
    // 3D 舞台按 2x 渲染时这里缩小到 1920×1080，高质量重采样让粒子/泛光更细腻
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';
  }

  // source：WebGL 画布；cards：photoCards（含 left/top/tilt/img/vis）；cssW/cssH：录制时舞台的 CSS 尺寸；photo：当前布局的卡片尺寸上限
  // rotated=true：把横屏舞台顺时针旋转 90° 写入竖屏画布（横屏顶部朝输出右侧，观众逆时针旋转手机 90° 后画面正立）
  draw(source, cards, cssW, cssH, photo, rotated = false) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#02050d';
    ctx.fillRect(0, 0, W, H);

    // 逻辑舞台尺寸：普通模式与输出画布一致；旋转模式为横屏（宽=输出高、高=输出宽）
    const lw = rotated ? H : W;
    const lh = rotated ? W : H;
    ctx.save();
    if (rotated) {
      ctx.translate(W, 0);
      ctx.rotate(Math.PI / 2);
    }
    ctx.drawImage(source, 0, 0, lw, lh);

    const fx = lw / cssW;
    const fy = lh / cssH;
    for (const card of cards) {
      const vis = card.vis;
      if (!vis || vis.opacity <= 0.001) continue;
      const img = card.img;
      if (!img.complete || !img.naturalWidth || !img.naturalHeight) continue;
      const cache = this.cardCache(card, cssW, cssH, fx, fy, photo, lw, lh);
      ctx.save();
      ctx.globalAlpha = Math.min(1, Math.max(0, vis.opacity));
      ctx.translate(card.left * lw, card.top * lh);
      ctx.rotate((card.tilt * Math.PI) / 180);
      ctx.scale(vis.scale, vis.scale);
      ctx.drawImage(cache.canvas, -cache.cardW / 2 - cache.margin, -cache.cardH / 2 - cache.margin);
      ctx.restore();
    }
    ctx.restore();
  }

  // 旋转横屏开头引导：整屏绘制引导视频（9:16），alpha<1 时叠化在当前合成画面之上
  drawHint(video, alpha = 1) {
    const ctx = this.ctx;
    const W = this.width;
    const H = this.height;
    const a = Math.min(1, Math.max(0, alpha));
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
      if (a >= 1) {
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
      }
      return false;
    }
    ctx.save();
    ctx.globalAlpha = a;
    if (a >= 1) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
    }
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const s = Math.min(W / vw, H / vh);
    const dw = vw * s;
    const dh = vh * s;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(video, (W - dw) / 2, (H - dh) / 2, dw, dh);
    ctx.restore();
    return true;
  }

  // 录屏结尾：把当前合成画面冻结为快照，随后 drawFade 在快照上叠黑色遮罩渐暗
  snapshot() {
    if (!this.fadeSnap) {
      this.fadeSnap = document.createElement('canvas');
      this.fadeSnap.width = this.width;
      this.fadeSnap.height = this.height;
    }
    const g = this.fadeSnap.getContext('2d', { alpha: false });
    g.drawImage(this.canvas, 0, 0);
  }

  drawFade(alpha) {
    if (!this.fadeSnap) return;
    const ctx = this.ctx;
    const a = Math.min(1, Math.max(0, alpha));
    ctx.globalAlpha = 1;
    ctx.drawImage(this.fadeSnap, 0, 0);
    if (a > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${a})`;
      ctx.fillRect(0, 0, this.width, this.height);
    }
  }

  clearFade() {
    this.fadeSnap = null;
  }

  // 同一张照片的卡片内容（渐变金边 + 圆角照片 + 光晕/投影）缓存成离屏画布，换照片或换横竖屏布局时重建
  cardCache(card, cssW, cssH, fx, fy, photo, lw = this.width, lh = this.height) {
    const metrics = card.metrics || photo || { maxW: 0.33, maxH: 0.64 };
    const img = card.img;
    const src = img.currentSrc || img.src;
    const key = `${src}|${img.naturalWidth}x${img.naturalHeight}|${cssW}x${cssH}|${lw}x${lh}|${metrics.maxW}x${metrics.maxH}`;
    if (card._cache && card._cache.key === key) return card._cache;

    const k = (fx + fy) / 2;
    const smCss = Math.min(cssW, cssH);
    // img：按布局比例限制边界（相对舞台宽/高），等比 contain 适配并允许小图放大（与 DOM 显式尺寸保持一致）
    const maxW = metrics.maxW * cssW;
    const maxH = metrics.maxH * cssH;
    const fit = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight);
    const imgW = img.naturalWidth * fit * fx;
    const imgH = img.naturalHeight * fit * fy;

    const padX = PHOTO_CARD_STYLE.pad * smCss * fx;
    const padY = PHOTO_CARD_STYLE.pad * smCss * fy;
    const cardW = imgW + 2 * padX;
    const cardH = imgH + 2 * padY;
    const radiusOuterX = PHOTO_CARD_STYLE.radiusOuter * smCss * fx;
    const radiusOuterY = PHOTO_CARD_STYLE.radiusOuter * smCss * fy;
    const radiusInnerX = PHOTO_CARD_STYLE.radiusInner * smCss * fx;
    const radiusInnerY = PHOTO_CARD_STYLE.radiusInner * smCss * fy;

    const margin = Math.ceil(0.1 * lh);
    const c = document.createElement('canvas');
    c.width = Math.ceil(cardW + 2 * margin);
    c.height = Math.ceil(cardH + 2 * margin);
    const g = c.getContext('2d');
    g.translate(margin, margin);

    // box-shadow（CSS 模糊半径与 canvas shadowBlur 的 σ 定义一致，直接换算）
    const shadowPass = (color, blurLevel, offsetLevel) => {
      g.save();
      g.shadowColor = color;
      g.shadowBlur = blurLevel * smCss * k;
      g.shadowOffsetY = offsetLevel * smCss * fy;
      g.fillStyle = '#000';
      roundRectPath(g, 0, 0, cardW, cardH, radiusOuterX, radiusOuterY);
      g.fill();
      g.restore();
    };
    shadowPass('rgba(255, 232, 186, 0.6)', PHOTO_CARD_STYLE.shadowGlow, 0);
    shadowPass('rgba(255, 204, 138, 0.32)', PHOTO_CARD_STYLE.shadowWide, 0);
    shadowPass('rgba(0, 0, 0, 0.55)', PHOTO_CARD_STYLE.shadowDark, PHOTO_CARD_STYLE.shadowOffset);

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
