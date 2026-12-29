import * as THREE from 'three';

const MAX_SMOKE = 420;

function makeSmokeTexture(size = 128) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  let seed = 90210;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 18; i++) {
    const a = rnd() * Math.PI * 2;
    const d = rnd() * size * 0.24;
    const x = size / 2 + Math.cos(a) * d;
    const y = size / 2 + Math.sin(a) * d;
    const r = size * (0.14 + rnd() * 0.2);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.09)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

const VERTEX_SHADER = /* glsl */ `
uniform float uHeight;
uniform float uTanHalfFov;
attribute vec3 aColor;
attribute vec2 aData;
varying vec3 vColor;
varying float vAlpha;

void main() {
  vColor = aColor;
  vAlpha = aData.y;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float px = aData.x * uHeight / (2.0 * uTanHalfFov * max(-mv.z, 0.5));
  gl_PointSize = min(520.0, max(1.0, px));
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform sampler2D uMap;
varying vec3 vColor;
varying float vAlpha;

void main() {
  float a = texture2D(uMap, gl_PointCoord).a;
  gl_FragColor = vec4(vColor, a * vAlpha);
}
`;

// 烟花爆炸后残留的彩色烟雾（柔和半透明，慢慢膨胀飘散）
export class SmokeSystem {
  constructor(scene) {
    this.puffs = [];
    const geo = new THREE.BufferGeometry();
    this.posArr = new Float32Array(MAX_SMOKE * 3);
    this.colArr = new Float32Array(MAX_SMOKE * 3);
    this.dataArr = new Float32Array(MAX_SMOKE * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aData', new THREE.BufferAttribute(this.dataArr, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uHeight: { value: 1080 },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(22.5)) },
        uMap: { value: makeSmokeTexture() },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.NormalBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = -8;
    scene.add(this.points);
  }

  setViewport(heightPx, tanHalfFov) {
    this.material.uniforms.uHeight.value = heightPx;
    this.material.uniforms.uTanHalfFov.value = tanHalfFov;
  }

  burst({
    pos,
    color,
    count = 6,
    spread = 5,
    size = 10,
    life = [2.2, 4.0],
    alpha = 0.16,
    colorMix = 0.62,
    drift = 1.0,
    lift = 0.3,
  }) {
    const c = color && color.isColor ? color : new THREE.Color(color ?? '#ffd9a0');
    // 被烟花照亮的烟：烟花色 + 少量冷灰底
    const baseR = Math.min(1, c.r * colorMix + 0.07) * 0.72;
    const baseG = Math.min(1, c.g * colorMix + 0.08) * 0.72;
    const baseB = Math.min(1, c.b * colorMix + 0.1) * 0.72;
    for (let i = 0; i < count; i++) {
      if (this.puffs.length >= MAX_SMOKE) this.puffs.shift();
      const u = Math.random() * 2 - 1;
      const phi = Math.random() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const off = spread * (0.15 + Math.random() * 0.85);
      const ox = Math.cos(phi) * s * off;
      const oy = u * off * 0.65;
      const oz = Math.sin(phi) * s * off * 0.5;
      const lifeMax = life[0] + Math.random() * (life[1] - life[0]);
      const br = 0.75 + Math.random() * 0.5;
      this.puffs.push({
        x: pos.x + ox,
        y: pos.y + oy,
        z: pos.z + oz,
        vx: (ox / (spread || 1)) * (0.5 + Math.random() * 0.9) * drift + 0.18,
        vy: (0.15 + Math.random() * 0.55) * lift + (oy / (spread || 1)) * 0.3,
        vz: (Math.random() - 0.5) * 0.3,
        size0: size * (0.65 + Math.random() * 0.8),
        grow: 1.7 + Math.random() * 0.9,
        r: baseR * br,
        g: baseG * br,
        b: baseB * br,
        alpha0: alpha * (0.65 + Math.random() * 0.6),
        life: lifeMax,
        maxLife: lifeMax,
      });
    }
  }

  clear() {
    this.puffs.length = 0;
    this.geometry.setDrawRange(0, 0);
  }

  update(dt) {
    let n = 0;
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.puffs[i] = this.puffs[this.puffs.length - 1];
        this.puffs.pop();
        continue;
      }
      const k = 1 - p.life / p.maxLife;
      const dragF = Math.exp(-0.55 * dt);
      p.vx *= dragF;
      p.vy = p.vy * dragF + 0.1 * dt;
      p.vz *= dragF;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      const o = n * 3;
      this.posArr[o] = p.x;
      this.posArr[o + 1] = p.y;
      this.posArr[o + 2] = p.z;
      this.colArr[o] = p.r;
      this.colArr[o + 1] = p.g;
      this.colArr[o + 2] = p.b;
      const d = n * 2;
      this.dataArr[d] = p.size0 * (1 + (p.grow - 1) * Math.pow(k, 0.6));
      this.dataArr[d + 1] = p.alpha0 * smoothstep(0, 0.1, k) * Math.pow(1 - k, 1.25);
      n++;
    }
    this.geometry.setDrawRange(0, n);
    this.geometry.attributes.position.needsUpdate = true;
    this.geometry.attributes.aColor.needsUpdate = true;
    this.geometry.attributes.aData.needsUpdate = true;
  }
}

function smoothstep(a, b, x) {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
}
