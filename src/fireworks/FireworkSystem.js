import * as THREE from 'three';
import { ShapeFirework } from './ShapeFirework.js';
import { BurstFirework } from './BurstFirework.js';
import { SmokeSystem } from './SmokeSystem.js';
import { mulberry32 } from '../patterns.js';

const PALETTES = {
  pink: { main: '#ff3f9e', colors: ['#ff3f9e', '#ff62b2', '#ff86c6', '#ff2f86'] },
  magenta: { main: '#ff4fb0', colors: ['#ff4fb0', '#ff6cc0', '#ff3f90', '#ff9ad2'] },
  purple: { main: '#a55bff', colors: ['#a55bff', '#b97aff', '#8f6bff', '#c79bff'] },
  violet: { main: '#7f6bff', colors: ['#7f6bff', '#9a8cff', '#b06bff', '#6b7cff'] },
  blue: { main: '#4f96ff', colors: ['#4f96ff', '#62b4ff', '#7fd2ff', '#3f7fff'] },
  gold: { main: '#ffc66a', colors: ['#ffc66a', '#ffb04f', '#ffe0a0', '#ffd27a'] },
  white: { main: '#fff1d6', colors: ['#fff6e8', '#ffe9c8', '#ffffff', '#ffe0b0'] },
  red: { main: '#ff5a4a', colors: ['#ff5a4a', '#ff7a5e', '#ff4f6e', '#ff8a6a'] },
};

// 背景烟花主色调（参考真实夜景：粉、紫、金、蓝、白为主）
export const AMBIENT_PALETTE = [
  'pink',
  'purple',
  'gold',
  'blue',
  'magenta',
  'violet',
  'white',
  'pink',
  'purple',
  'gold',
  'blue',
  'red',
];

const colorCache = new Map();
function colorOf(hex) {
  let c = colorCache.get(hex);
  if (!c) {
    const col = new THREE.Color(hex);
    c = [col.r, col.g, col.b];
    colorCache.set(hex, c);
  }
  return c;
}

function avgColor(colors) {
  let r = 0;
  let g = 0;
  let b = 0;
  const n = colors.length / 3;
  if (!n) return new THREE.Color('#ffd9a0');
  for (let i = 0; i < n; i++) {
    r += colors[i * 3];
    g += colors[i * 3 + 1];
    b += colors[i * 3 + 2];
  }
  return new THREE.Color(r / n, g / n, b / n);
}

const camDist = (y, z) => (y - 3) * 0.24192 + (36 - z) * 0.9703;

export class FireworkSystem {
  constructor(scene, rockets, audio, world = null) {
    this.group = new THREE.Group();
    scene.add(this.group);
    this.rockets = rockets;
    this.audio = audio;
    this.world = world;
    this.smoke = new SmokeSystem(scene);
    this.items = []; // { kind: 'shape' | 'ambient', fw }
    this.ambientMin = 1.1;
    this.ambientMax = 2.4;
    this.ambientTimer = 1.0;
    this.ambientEnabled = true;
    this.maxAmbient = 10;
    this.xScale = 1; // 竖屏时收窄随机烟花横向范围，避免大量出画
    this.heightPx = 1080;
    this.tanHalfFov = Math.tan(THREE.MathUtils.degToRad(22.5));
    this.rand = mulberry32((Date.now() & 0xffffffff) || 1);
  }

  setViewport(heightPx, tanHalfFov) {
    this.heightPx = heightPx;
    this.tanHalfFov = tanHalfFov;
    for (const it of this.items) it.fw.setViewport(heightPx, tanHalfFov);
    this.smoke.setViewport(heightPx, tanHalfFov);
  }

  setAmbientInterval(min, max) {
    this.ambientMin = min;
    this.ambientMax = max;
  }

  setAmbientEnabled(on) {
    this.ambientEnabled = on;
  }

  setHorizontalScale(scale) {
    this.xScale = scale;
  }

  // 从海平线灯带处升起，并让弹道在画面上看起来是竖直的
  horizonStart(center) {
    const rand = this.rand;
    const z = -150 + rand() * 10;
    const ratio = camDist(0.8, z) / camDist(center.y, center.z);
    const x = center.x * ratio + (rand() - 0.5) * 2.5;
    return new THREE.Vector3(x, 0.8, z);
  }

  spawnShape(pattern, opts = {}) {
    const fw = new ShapeFirework(pattern, opts);
    fw.setViewport(this.heightPx, this.tanHalfFov);
    this.group.add(fw.points);
    this.items.push({ kind: 'shape', fw });
    return fw;
  }

  // 发射一枚图案烟花弹：火箭从海平线升空 → 爆炸 → 粒子聚合成图案
  // light / smoke 可关掉，避免文字类烟花背后出现一片黄雾
  launchShapeShell(
    pattern,
    center,
    {
      launchDur = 0.82,
      launchFrom = null,
      shellColor = '#ffd9a0',
      boomPower = 0.85,
      shape = {},
      onSpawn = null,
      light = true,
      smoke = true,
    } = {},
  ) {
    this.audio.launch(boomPower * 0.8, launchDur);
    const start = launchFrom ?? this.horizonStart(center);
    const avg = avgColor(pattern.colors);
    this.rockets.launch({
      start,
      end: center.clone(),
      dur: launchDur,
      color: new THREE.Color(shellColor),
      sparkRate: 120,
      sparkSize: 0.48,
      headSize: 1.15,
      onDone: () => {
        this.audio.boom(boomPower);
        const fw = this.spawnShape(pattern, { ...shape, origin: center.clone() });
        if (onSpawn) onSpawn(fw);
        if (this.world && light) {
          this.world.addBurstLight({ pos: center, color: avg, power: boomPower * 0.95, spread: 26, life: 1.7 });
        }
        if (smoke) {
          this.smoke.burst({
            pos: center,
            color: avg,
            count: 3,
            spread: 5,
            size: 9,
            life: [2.0, 3.4],
            alpha: 0.09,
            colorMix: 0.45,
          });
        }
      },
    });
  }

  spawnBurst(config) {
    const fw = new BurstFirework(config);
    fw.setViewport(this.heightPx, this.tanHalfFov);
    this.group.add(fw.points);
    this.items.push({ kind: 'ambient', fw });
    if (config.smoke) this.smoke.burst(config.smoke);
    if (this.world && config.light) {
      this.world.addBurstLight({
        pos: config.origin,
        color: config.light.color,
        power: config.light.power,
        spread: config.light.spread,
        life: config.light.life,
      });
    }
  }

  // 背后的小烟花：随机位置 / 类型 / 配色，火箭从海平线灯带升起
  launchAmbient() {
    let ambientCount = 0;
    for (const it of this.items) if (it.kind === 'ambient') ambientCount++;
    if (ambientCount >= this.maxAmbient) return;

    const rand = this.rand;
    const r = rand();
    let type;
    let center;
    if (r < 0.2) {
      // 岸边低空喷泉 / 花束
      type = 'fountain';
      center = new THREE.Vector3((rand() * 2 - 1) * 82 * this.xScale, 2 + rand() * 3.5, -92 - rand() * 22);
    } else {
      center = new THREE.Vector3((rand() * 2 - 1) * 60 * this.xScale, 20 + rand() * 28, -68 - rand() * 26);
      const t = rand();
      if (t < 0.44) type = 'peony';
      else if (t < 0.62) type = 'glitter';
      else if (t < 0.78) type = 'dahlia';
      else if (t < 0.9) type = 'cascade';
      else type = 'willow';
    }
    const built = this.buildBurst(type, center, rand);
    const end = built.config.origin.clone();
    const dur = type === 'fountain' ? 0.45 + rand() * 0.2 : 0.52 + rand() * 0.28;
    this.audio.launch(0.4, dur);
    this.rockets.launch({
      start: this.horizonStart(end),
      end: end.clone(),
      dur,
      color: built.primary,
      sparkRate: type === 'fountain' ? 70 : 58,
      sparkSize: 0.3,
      headSize: 0.8,
      onDone: () => {
        this.audio.boom(type === 'fountain' ? 0.32 + rand() * 0.12 : 0.34 + rand() * 0.16);
        this.spawnBurst(built.config);
      },
    });
  }

  // 指定类型 / 位置 / 配色的烟花弹（演出编排用）；scale 缩放爆开半径（1 = 默认大小）
  launchBurstShell(type, center, { palette = null, launchDur = 0.85, power = 0.95, scale = 1, rocketColor = '#ffd9a0' } = {}) {
    const built = this.buildBurst(type, center, this.rand, palette, scale);
    const end = built.config.origin.clone();
    this.audio.launch(power * 0.8, launchDur);
    this.rockets.launch({
      start: this.horizonStart(end),
      end: end.clone(),
      dur: launchDur,
      color: new THREE.Color(rocketColor),
      sparkRate: 120,
      sparkSize: 0.5,
      headSize: 1.15,
      onDone: () => {
        this.audio.boom(power);
        this.spawnBurst(built.config);
      },
    });
  }

  // 拖尾很长的金色彗星式升空（终章前的引子），到达顶点后炸开大花
  launchComet(target, { dur = 1.9, palette = 'gold', type = 'grand', power = 1.2 } = {}) {
    const start = this.horizonStart(target);
    this.audio.launch(0.9, dur);
    this.rockets.launch({
      start,
      end: target.clone(),
      dur,
      color: new THREE.Color('#ffcf7a'),
      sparkRate: 520,
      sparkSize: 0.8,
      headSize: 1.95,
      sparkLife: [0.75, 1.7],
      sparkJitter: 1.35,
      sparkGravity: 1.1,
      arcX: (this.rand() < 0.5 ? -1 : 1) * (9 + this.rand() * 5) * this.xScale,
      onDone: () => {
        this.audio.boom(power);
        const built = this.buildBurst(type, target, this.rand, palette);
        this.spawnBurst(built.config);
      },
    });
  }

  // 没有照片时的终章大烟花
  launchGrandShell(center) {
    this.launchBurstShell('grand', center, { launchDur: 0.85, power: 1.05 });
  }

  buildBurst(type, center, rand, paletteKey = null, scale = 1) {
    const v = [];
    const c = [];
    const s = [];
    const sd = [];
    const tr = [];
    const push = (vx, vy, vz, hex, size, trail, bright = 1, crackle = false) => {
      v.push(vx, vy, vz);
      const col = colorOf(hex);
      const k = bright * (0.8 + rand() * 0.4);
      c.push(col[0] * k, col[1] * k, col[2] * k);
      s.push(size);
      sd.push(rand(), rand(), crackle ? 0.82 + rand() * 0.18 : rand() * 0.72);
      tr.push(trail);
    };
    const dir = () => {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const st = Math.sqrt(1 - u * u);
      return [Math.cos(phi) * st, u, Math.sin(phi) * st];
    };
    const pickHex = (pal) => pal.colors[(rand() * pal.colors.length) | 0];
    const randPalette = () => PALETTES[AMBIENT_PALETTE[(rand() * AMBIENT_PALETTE.length) | 0]];

    let pal = paletteKey ? PALETTES[paletteKey] : randPalette();
    let life = 2.1;
    let drag = 1.55;
    let gravity = 2.3;
    let brightness = 1.14;
    let smokeCfg = { count: 5, spread: 4.5, size: 9, life: [2.0, 3.6], alpha: 0.14, colorMix: 0.55 };
    let lightPower = 0.85;
    let lightSpread = 24;
    let lightLife = 1.9;

    if (type === 'peony') {
      const pal2 = rand() < 0.3 ? randPalette() : null;
      const count = 120 + Math.floor(rand() * 70);
      const spMin = 5.6;
      const spMax = 9.4;
      for (let i = 0; i < count; i++) {
        const d = dir();
        const sp = (spMin + rand() * (spMax - spMin)) * (rand() < 0.82 ? 1 : 0.35 + rand() * 0.3);
        let hex = pickHex(pal);
        if (pal2 && rand() < 0.32) hex = pickHex(pal2);
        if (rand() < 0.07) hex = '#fff4e2';
        push(d[0] * sp, d[1] * sp, d[2] * sp, hex, 0.3 + rand() * 0.22, 0.2 + rand() * 0.22);
      }
      // 花心（另一种颜色的小花瓣）
      const coreHex = rand() < 0.5 ? '#fff2d4' : pickHex(PALETTES.gold);
      const coreN = 18 + Math.floor(rand() * 14);
      for (let i = 0; i < coreN; i++) {
        const d = dir();
        const sp = spMin * 0.4 * (0.75 + rand() * 0.5);
        push(d[0] * sp, d[1] * sp, d[2] * sp, coreHex, 0.28 + rand() * 0.18, 0.1 + rand() * 0.08, 1.12, rand() < 0.35);
      }
      // 中心碎星
      for (let i = 0; i < 26; i++) {
        const d = dir();
        const sp = 0.5 + rand() * 2.2;
        push(d[0] * sp, d[1] * sp, d[2] * sp, '#fff6e6', 0.22 + rand() * 0.14, 0.03 + rand() * 0.02, 1.25, true);
      }
      life = 2.0 + rand() * 0.45;
      drag = 1.55;
      gravity = 2.3;
      brightness = 1.12;
    } else if (type === 'dahlia') {
      const count = 68 + Math.floor(rand() * 34);
      const spMin = 6.4;
      const spMax = 10.2;
      for (let i = 0; i < count; i++) {
        const d = dir();
        const sp = spMin + rand() * (spMax - spMin);
        const hex = rand() < 0.09 ? '#fff6e8' : pickHex(pal);
        push(d[0] * sp, d[1] * sp, d[2] * sp, hex, 0.34 + rand() * 0.2, 0.46 + rand() * 0.26, 1.05);
      }
      const coreHex = paletteKey === 'gold' || paletteKey === 'white' ? '#ffffff' : pickHex(PALETTES.gold);
      for (let i = 0; i < 16; i++) {
        const d = dir();
        const sp = spMin * 0.32 * (0.8 + rand() * 0.4);
        push(d[0] * sp, d[1] * sp, d[2] * sp, coreHex, 0.28 + rand() * 0.16, 0.12 + rand() * 0.08, 1.15, rand() < 0.4);
      }
      life = 2.3 + rand() * 0.5;
      drag = 1.42;
      gravity = 3.0;
      brightness = 1.3;
      smokeCfg = { count: 6, spread: 5, size: 12, life: [2.4, 4.2], alpha: 0.14, colorMix: 0.5 };
      lightPower = 0.95;
      lightSpread = 28;
      lightLife = 2.1;
    } else if (type === 'willow') {
      if (!paletteKey) pal = rand() < 0.75 ? PALETTES.gold : PALETTES.white;
      const count = 78 + Math.floor(rand() * 42);
      const spMin = 4.8;
      const spMax = 7.8;
      for (let i = 0; i < count; i++) {
        const d = dir();
        const sp = spMin + rand() * (spMax - spMin);
        push(d[0] * sp, d[1] * sp * 0.82, d[2] * sp, pickHex(pal), 0.32 + rand() * 0.18, 0.52 + rand() * 0.3, 1.06);
      }
      life = 2.9 + rand() * 0.6;
      drag = 1.0;
      gravity = 4.8;
      brightness = 1.22;
      smokeCfg = { count: 5, spread: 5, size: 11, life: [2.6, 4.2], alpha: 0.12, colorMix: 0.5 };
      lightPower = 0.8;
      lightSpread = 26;
      lightLife = 2.2;
    } else if (type === 'cascade') {
      if (!paletteKey) {
        const p = rand();
        pal = p < 0.42 ? PALETTES.purple : p < 0.72 ? PALETTES.violet : PALETTES.blue;
      }
      const count = 85 + Math.floor(rand() * 40);
      const spMin = 5.4;
      const spMax = 8.8;
      for (let i = 0; i < count; i++) {
        const d = dir();
        const sp = spMin + rand() * (spMax - spMin);
        const hex = rand() < 0.26 ? '#fff2e6' : pickHex(pal);
        push(d[0] * sp, d[1] * sp, d[2] * sp, hex, 0.3 + rand() * 0.18, 0.5 + rand() * 0.3, 1.04, rand() < 0.15);
      }
      life = 2.7 + rand() * 0.5;
      drag = 1.12;
      gravity = 3.8;
      brightness = 1.2;
      smokeCfg = { count: 6, spread: 5, size: 11, life: [2.4, 4.0], alpha: 0.14, colorMix: 0.55 };
      lightPower = 0.85;
      lightSpread = 27;
      lightLife = 2.1;
    } else if (type === 'glitter') {
      if (!paletteKey) {
        const p = rand();
        pal = p < 0.3 ? PALETTES.blue : p < 0.55 ? PALETTES.pink : p < 0.78 ? PALETTES.purple : p < 0.9 ? PALETTES.white : PALETTES.gold;
      }
      const count = 150 + Math.floor(rand() * 70);
      const spMin = 4.8;
      const spMax = 6.4;
      for (let i = 0; i < count; i++) {
        const d = dir();
        const sp = spMin + rand() * (spMax - spMin);
        const hex = rand() < 0.14 ? '#fff6ea' : pickHex(pal);
        push(d[0] * sp, d[1] * sp, d[2] * sp, hex, 0.3 + rand() * 0.22, 0.02 + rand() * 0.02, 1.05, rand() < 0.75);
      }
      life = 1.5 + rand() * 0.4;
      drag = 1.35;
      gravity = 1.8;
      brightness = 1.32;
      smokeCfg = { count: 3, spread: 3, size: 6, life: [1.8, 3.0], alpha: 0.08, colorMix: 0.45 };
      lightPower = 0.5;
      lightSpread = 18;
      lightLife = 1.4;
    } else if (type === 'fountain') {
      if (!paletteKey) {
        const p = rand();
        pal = p < 0.34 ? PALETTES.gold : p < 0.52 ? PALETTES.white : p < 0.7 ? PALETTES.pink : p < 0.86 ? PALETTES.purple : PALETTES.blue;
      }
      const count = 64 + Math.floor(rand() * 46);
      for (let i = 0; i < count; i++) {
        const ang = (rand() - 0.5) * 1.5;
        const tilt = (rand() - 0.5) * 0.55;
        const sp = 6.8 + rand() * 5.5;
        const ct = Math.cos(tilt);
        const dx = Math.sin(ang) * ct;
        const dy = Math.cos(ang) * ct;
        const dz = Math.sin(tilt);
        const hex = rand() < 0.1 ? '#fff6ea' : pickHex(pal);
        push(dx * sp, dy * sp, dz * sp, hex, 0.28 + rand() * 0.16, 0.1 + rand() * 0.1, 1.08, rand() < 0.2);
      }
      life = 1.35 + rand() * 0.5;
      drag = 1.05;
      gravity = 6.2;
      brightness = 1.3;
      smokeCfg = { count: 5, spread: 3.5, size: 8, life: [2.0, 3.4], alpha: 0.14, colorMix: 0.55, lift: 0.55 };
      lightPower = 0.6;
      lightSpread = 16;
      lightLife = 1.5;
      // 喷泉更高更窄，倒影点稍微靠上
      center = center.clone();
      center.y += 4;
    } else if (type === 'grand') {
      if (!paletteKey) {
        const p = rand();
        pal = p < 0.35 ? PALETTES.white : p < 0.62 ? PALETTES.gold : p < 0.82 ? PALETTES.pink : PALETTES.purple;
      }
      const count = 150 + Math.floor(rand() * 40);
      const spMin = 8.2;
      const spMax = 13.6;
      for (let i = 0; i < count; i++) {
        const d = dir();
        const sp = (spMin + rand() * (spMax - spMin)) * (rand() < 0.86 ? 1 : 0.4 + rand() * 0.3);
        let hex = pickHex(pal);
        if (rand() < 0.2) hex = pickHex(PALETTES.gold);
        if (rand() < 0.08) hex = '#ffffff';
        push(d[0] * sp, d[1] * sp, d[2] * sp, hex, 0.4 + rand() * 0.24, 0.46 + rand() * 0.3, 1.08);
      }
      for (let i = 0; i < 26; i++) {
        const d = dir();
        const sp = spMin * 0.4 * (0.8 + rand() * 0.4);
        push(d[0] * sp, d[1] * sp, d[2] * sp, rand() < 0.5 ? '#ffffff' : pickHex(PALETTES.gold), 0.32 + rand() * 0.18, 0.12 + rand() * 0.1, 1.18, rand() < 0.5);
      }
      // 外围零星大颗碎星
      for (let i = 0; i < 34; i++) {
        const d = dir();
        const sp = spMax * (0.55 + rand() * 0.55);
        push(d[0] * sp, d[1] * sp, d[2] * sp, '#fff4e0', 0.3 + rand() * 0.18, 0.04 + rand() * 0.03, 1.25, true);
      }
      life = 2.7 + rand() * 0.6;
      drag = 1.32;
      gravity = 2.9;
      brightness = 1.32;
      smokeCfg = { count: 9, spread: 6.5, size: 14, life: [2.8, 4.6], alpha: 0.17, colorMix: 0.5 };
      lightPower = 1.5;
      lightSpread = 34;
      lightLife = 2.3;
    } else {
      // 兜底当牡丹
      return this.buildBurst('peony', center, rand, paletteKey, scale);
    }

    if (scale !== 1) {
      for (let i = 0; i < v.length; i++) v[i] *= scale;
    }

    const lightColor = new THREE.Color(pal.main);
    const count = v.length / 3;
    return {
      config: {
        origin: center.clone(),
        velocities: new Float32Array(v),
        colors: new Float32Array(c),
        sizes: new Float32Array(s),
        seeds: new Float32Array(sd),
        trails: new Float32Array(tr),
        count,
        life,
        drag,
        gravity,
        brightness,
        smoke: { ...smokeCfg, pos: center.clone(), color: lightColor },
        light: { color: lightColor, power: lightPower, spread: lightSpread, life: lightLife },
      },
      primary: new THREE.Color(pal.colors[0]),
    };
  }

  clearSmoke() {
    this.smoke.clear();
  }

  update(dt) {
    if (this.ambientEnabled) {
      this.ambientTimer -= dt;
      if (this.ambientTimer <= 0) {
        this.ambientTimer = this.ambientMin + this.rand() * (this.ambientMax - this.ambientMin);
        this.launchAmbient();
      }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.fw.update(dt);
      if (!it.fw.alive) {
        this.group.remove(it.fw.points);
        it.fw.dispose();
        this.items.splice(i, 1);
      }
    }
    this.smoke.update(dt);
  }

  clearShapes() {
    for (let i = this.items.length - 1; i >= 0; i--) {
      if (this.items[i].kind !== 'shape') continue;
      const it = this.items[i];
      this.group.remove(it.fw.points);
      it.fw.dispose();
      this.items.splice(i, 1);
    }
  }
}
