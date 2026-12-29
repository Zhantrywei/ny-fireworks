import * as THREE from 'three';
import { mulberry32 } from './patterns.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function makeGlowTexture(size = 128) {
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.6)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const smoothstep = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

// ---------- 夜空（带会被烟花照亮的低云） ----------
function createSky(scene) {
  const geo = new THREE.SphereGeometry(520, 32, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uTop: { value: new THREE.Color('#01030a') },
      uMid: { value: new THREE.Color('#050b19') },
      uHorizon: { value: new THREE.Color('#101d38') },
      uGlow: { value: new THREE.Color('#3d5a8c') },
      uFlash: { value: new THREE.Vector3(0, 0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGlow;
      uniform vec3 uFlash;
      varying vec3 vDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.05 + vec2(17.3, 9.1);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, h));
        col = mix(col, uTop, smoothstep(0.14, 0.72, h));
        float haze = exp(-abs(h) * 20.0);
        col += uGlow * haze * 0.3;

        // 低空薄云：本身很暗，靠烟花闪光 uFlash 照亮
        float ang = atan(d.x, -d.z);
        float flashL = dot(uFlash, vec3(0.3333));
        vec2 uv = vec2(ang * 1.55 + uTime * 0.004, h * 5.2);
        float n = fbm(uv * 1.35 + vec2(0.0, 2.7));
        float n2 = fbm(uv * 2.9 - vec2(uTime * 0.008, 1.4));
        float cloud = smoothstep(0.42, 0.8, n * 0.72 + n2 * 0.34);
        float band = smoothstep(0.015, 0.07, h) * (1.0 - smoothstep(0.24, 0.58, h));
        float litK = clamp(0.12 + flashL * 1.3, 0.0, 0.7);
        vec3 cloudBase = mix(vec3(0.012, 0.02, 0.045), vec3(0.035, 0.05, 0.1), smoothstep(0.0, 0.35, h));
        vec3 litCol = uFlash * 0.66 + uGlow * 0.1 * (0.4 + 0.6 * haze);
        col = mix(col, cloudBase + litCol * (0.55 + 0.8 * cloud), cloud * band * litK);
        // 烟花闪光整体微微提亮低空
        col += uFlash * 0.022 * smoothstep(0.55, 0.0, h);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -100;
  mesh.frustumCulled = false;
  scene.add(mesh);
  return mat;
}

function createStars(scene) {
  const count = 900;
  const rng = mulberry32(2027);
  const pos = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 2);
  const tints = ['#ffffff', '#d6e6ff', '#fff0d2', '#c2d8ff', '#ffe2e2'];
  const radius = 480;
  for (let i = 0; i < count; i++) {
    const az = rng() * Math.PI * 2;
    const y = 0.04 + rng() * 0.96;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    pos[i * 3] = Math.cos(az) * r * radius;
    pos[i * 3 + 1] = y * radius;
    pos[i * 3 + 2] = Math.sin(az) * r * radius;
    const c = new THREE.Color(tints[(rng() * tints.length) | 0]);
    const br = 0.25 + rng() * 0.6;
    colors[i * 3] = c.r * br;
    colors[i * 3 + 1] = c.g * br;
    colors[i * 3 + 2] = c.b * br;
    seeds[i * 2] = rng();
    seeds[i * 2 + 1] = rng();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 2));
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPixelRatio;
      attribute vec3 aColor;
      attribute vec2 aSeed;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float tw = 0.5 + 0.5 * sin(uTime * (0.5 + 1.6 * aSeed.y) + aSeed.x * 40.0);
        vColor = aColor;
        vAlpha = tw;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (0.9 + 1.8 * aSeed.x) * uPixelRatio;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        if (r > 1.0) discard;
        float fall = smoothstep(1.0, 0.0, r);
        gl_FragColor = vec4(vColor, fall * vAlpha * 0.85);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -50;
  scene.add(points);
  return mat;
}

// ---------- 远山剪影 + 山脚城市 + 岸线灯火 ----------
function createMountains(scene) {
  const W = 2048;
  const H = 320;
  const canvas = makeCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const rng = mulberry32(2027);

  // 山脊轮廓：左、右两侧高，中间低缓（参照真实夜景）
  const peaks = [
    [0.015, 0.3, 0.045],
    [0.085, 0.44, 0.05],
    [0.155, 0.68, 0.042],
    [0.225, 0.52, 0.05],
    [0.295, 0.32, 0.05],
    [0.385, 0.19, 0.06],
    [0.485, 0.13, 0.06],
    [0.58, 0.16, 0.05],
    [0.665, 0.3, 0.055],
    [0.745, 0.5, 0.05],
    [0.82, 0.42, 0.045],
    [0.89, 0.64, 0.045],
    [0.96, 0.42, 0.055],
  ];
  const ridge = (f, shift = 0, scale = 1) => {
    let h = 0.05;
    for (const [c, ph, pw] of peaks) {
      const d = (f - c + shift) / pw;
      h += ph * Math.exp(-d * d);
    }
    h += 0.03 * Math.sin(f * 160 + Math.sin(f * 47) * 2.6) + 0.016 * Math.sin(f * 390 + 1.3);
    return Math.min(0.92, Math.max(0.06, h * scale));
  };

  const ridgePath = (shift, scale, mul) => {
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (let x = 0; x <= W; x += 2) {
      const y = H - ridge(x / W, shift, scale) * mul * H;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
  };

  // 后面一层更淡的远山，增加层次
  ctx.save();
  ctx.globalAlpha = 0.62;
  ridgePath(0.11, 1.04, 0.86);
  ctx.fillStyle = '#0a1628';
  ctx.fill();
  ctx.restore();

  // 主山脊
  ridgePath(0, 1, 0.94);
  const mg = ctx.createLinearGradient(0, H * 0.15, 0, H);
  mg.addColorStop(0, '#03070f');
  mg.addColorStop(0.7, '#040b17');
  mg.addColorStop(1, '#0a1526');
  ctx.fillStyle = mg;
  ctx.fill();

  // 山脚城市楼群（左右两片 + 中间少量）
  const clusters = [
    { c: 0.19, w: 0.16, tall: 1.0 },
    { c: 0.3, w: 0.07, tall: 0.7 },
    { c: 0.76, w: 0.15, tall: 1.0 },
    { c: 0.9, w: 0.08, tall: 0.85 },
    { c: 0.5, w: 0.08, tall: 0.45 },
  ];
  const winColors = ['#ffd58a', '#ffe9b8', '#ffc46e', '#fff3d2', '#9fd6ff'];
  for (const cl of clusters) {
    let x = (cl.c - cl.w) * W;
    const xEnd = (cl.c + cl.w) * W;
    while (x < xEnd) {
      const edge = 1 - Math.abs((x / W - cl.c) / cl.w);
      const w = 8 + rng() * 22;
      const bh = (10 + rng() * 34) * cl.tall * (0.45 + 0.75 * edge);
      const top = H - bh;
      ctx.fillStyle = '#050c18';
      ctx.fillRect(x, top, w, bh + 2);
      if (rng() < 0.3) ctx.fillRect(x + w * 0.18, top - 4, w * 0.64, 5);
      if (rng() < 0.22) {
        const ax = x + w * 0.5;
        const ah = 6 + rng() * 8;
        ctx.fillStyle = '#050c18';
        ctx.fillRect(ax, top - ah, 1.6, ah);
        ctx.fillStyle = '#ff5a5a';
        ctx.fillRect(ax - 0.6, top - ah - 1.5, 2.8, 2.8);
      }
      // 零星亮窗
      const rows = Math.floor((bh - 5) / 6);
      const cols = Math.floor((w - 4) / 5);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rng() > 0.2) continue;
          ctx.globalAlpha = 0.35 + rng() * 0.55;
          ctx.fillStyle = winColors[(rng() * winColors.length) | 0];
          ctx.fillRect(x + 3 + c * 5, top + 4 + r * 6, 2, 2.6);
        }
      }
      ctx.globalAlpha = 1;
      x += w + 2 + rng() * 6;
    }
  }
  // 山坡上零散的住家灯火
  for (let i = 0; i < 90; i++) {
    const pick = clusters[(rng() * 3) | 0];
    const f = pick.c + (rng() * 2 - 1) * pick.w * 0.9;
    const h = Math.min(0.55, ridge(f, 0, 1) * (0.25 + rng() * 0.35));
    ctx.globalAlpha = 0.4 + rng() * 0.5;
    ctx.fillStyle = winColors[(rng() * winColors.length) | 0];
    ctx.fillRect(f * W, H - h * H * 0.94, 1.8, 2.2);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(640, 52), mat);
  mesh.position.set(0, 26, -300);
  mesh.renderOrder = -30;
  scene.add(mesh);

  // 岸线灯火带（细小暖色亮点）
  const glowTex = makeGlowTexture();
  const N = 760;
  const positions = new Float32Array(N * 3);
  const colors = new Float32Array(N * 3);
  const warm = ['#ffd9a0', '#ffc070', '#fff0cc', '#ffb85c', '#ffe6b8'];
  const centering = [0.19, 0.19, 0.3, 0.76, 0.76, 0.9, 0.5, 0.5];
  for (let i = 0; i < N; i++) {
    let f;
    if (rng() < 0.8) {
      const c = centering[(rng() * centering.length) | 0];
      f = c + (rng() + rng() + rng() - 1.5) * 0.11;
    } else {
      f = rng();
    }
    f = Math.min(1, Math.max(0, f));
    const x = (f - 0.5) * 640;
    const y = 0.5 + Math.pow(rng(), 2.2) * 2.4;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = -238 + rng() * 4;
    const col = new THREE.Color(warm[(rng() * warm.length) | 0]);
    const br = 0.5 + rng() * 0.7;
    colors[i * 3] = col.r * br;
    colors[i * 3 + 1] = col.g * br;
    colors[i * 3 + 2] = col.b * br;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const matP = new THREE.PointsMaterial({
    size: 0.78,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  const pts = new THREE.Points(geo, matP);
  pts.frustumCulled = false;
  pts.renderOrder = -12;
  scene.add(pts);
}

// ---------- 写意跨海大桥（远处暗色剪影 + 暖色桥灯，融入岸线灯带） ----------
function createBridge(scene) {
  const group = new THREE.Group();
  group.position.z = -185;
  const sil = new THREE.MeshBasicMaterial({ color: '#050d19', fog: false });
  const sil2 = new THREE.MeshBasicMaterial({ color: '#0b1a2c', fog: false });
  const glowTex = makeGlowTexture();

  const deck = new THREE.Mesh(new THREE.BoxGeometry(344, 0.75, 2.8), sil);
  deck.position.y = 5.1;
  group.add(deck);

  const pierGeo = new THREE.BoxGeometry(1.5, 4.9, 2.3);
  for (let x = -166; x <= 166; x += 11.5) {
    const pier = new THREE.Mesh(pierGeo, sil);
    pier.position.set(x, 2.45, 0);
    group.add(pier);
  }

  const rail = new THREE.Mesh(new THREE.BoxGeometry(344, 0.14, 0.22), sil2);
  rail.position.set(0, 5.86, 1.35);
  group.add(rail);

  // 桥面路灯（暖金色细点，与岸线灯带连成一片）
  const lampPositions = [];
  const lampColors = [];
  const warm = new THREE.Color('#ffd59a');
  for (let x = -170; x <= 170; x += 1.9) {
    lampPositions.push(x, 5.98, 1.42);
    const v = 0.45 + Math.random() * 0.55;
    lampColors.push(warm.r * v, warm.g * v, warm.b * v);
  }
  const lampGeo = new THREE.BufferGeometry();
  lampGeo.setAttribute('position', new THREE.Float32BufferAttribute(lampPositions, 3));
  lampGeo.setAttribute('color', new THREE.Float32BufferAttribute(lampColors, 3));
  const lampMat = new THREE.PointsMaterial({
    size: 0.88,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  group.add(new THREE.Points(lampGeo, lampMat));

  const strip = new THREE.Mesh(
    new THREE.PlaneGeometry(340, 0.45),
    new THREE.MeshBasicMaterial({
      color: '#ffb86e',
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  strip.position.set(0, 5.98, 1.44);
  group.add(strip);

  // 双塔
  const towerXs = [-38, 38];
  const cyanPositions = [];
  const cyanColors = [];
  const towerLight = new THREE.Color('#cfe6ff');
  const beacons = [];
  for (const tx of towerXs) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(5.2, 5.2, 3), sil);
    base.position.set(tx, 2.6, 0);
    group.add(base);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.95, 25, 1.05), sil);
      leg.position.set(tx + side * 1.225, 16, 0);
      leg.rotation.z = side * 0.056;
      group.add(leg);
    }
    for (const y of [12.5, 20.5]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.6, 0.85), sil);
      beam.position.set(tx, y, 0);
      group.add(beam);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.4, 1.15), sil);
    cap.position.set(tx, 28.6, 0);
    group.add(cap);

    // 塔身细小冷白灯点（低调，不抢戏）
    for (const side of [-1, 1]) {
      for (let y = 7.2; y <= 27.4; y += 1.7) {
        const t = (y - 4) / 24;
        cyanPositions.push(tx + side * (2.4 - 1.45 * t), y, 0.62);
        const v = 0.35 + Math.random() * 0.3;
        cyanColors.push(towerLight.r * v, towerLight.g * v, towerLight.b * v);
      }
    }

    // 塔顶红色航空灯（小而暗）
    const beaconMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: '#ff5a4a',
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const beacon = new THREE.Sprite(beaconMat);
    beacon.position.set(tx, 30.3, 0);
    beacon.scale.setScalar(2.6);
    group.add(beacon);
    beacons.push({ sprite: beacon, phase: tx * 0.07 });
  }

  const cyanGeo = new THREE.BufferGeometry();
  cyanGeo.setAttribute('position', new THREE.Float32BufferAttribute(cyanPositions, 3));
  cyanGeo.setAttribute('color', new THREE.Float32BufferAttribute(cyanColors, 3));
  const cyanMat = new THREE.PointsMaterial({
    size: 0.62,
    map: glowTex,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    sizeAttenuation: true,
  });
  group.add(new THREE.Points(cyanGeo, cyanMat));

  // 斜拉索（细而暗，只在近看时隐约可见）
  const cablePos = [];
  for (const tx of towerXs) {
    for (let k = -11; k <= 11; k++) {
      cablePos.push(tx, 26.6, 0.1, tx + k * 3.5, 5.5, 0.5);
    }
  }
  const cableGeo = new THREE.BufferGeometry();
  cableGeo.setAttribute('position', new THREE.Float32BufferAttribute(cablePos, 3));
  const cableMat = new THREE.LineBasicMaterial({
    color: '#35597f',
    transparent: true,
    opacity: 0.2,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });
  group.add(new THREE.LineSegments(cableGeo, cableMat));

  scene.add(group);
  return {
    group,
    update(time) {
      for (const b of beacons) {
        b.sprite.scale.setScalar(2.3 + 0.9 * (0.5 + 0.5 * Math.sin(time * 2.2 + b.phase)));
      }
    },
  };
}

// ---------- 海面（波纹微光 + 岸灯倒影 + 烟花动态倒影） ----------
const MAX_REFL = 8;

function createSea(scene) {
  const geo = new THREE.PlaneGeometry(1600, 960);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uNear: { value: new THREE.Color('#030914') },
      uFar: { value: new THREE.Color('#081a2e') },
      uSheen: { value: new THREE.Color('#2f6ea8') },
      uWarm: { value: new THREE.Color('#ffb867') },
      uHaze: { value: new THREE.Color('#14243e') },
      uFlash: { value: new THREE.Vector3(0, 0, 0) },
      uReflA: { value: Array.from({ length: MAX_REFL }, () => new THREE.Vector4(0, 0, 1, 0)) },
      uReflC: { value: Array.from({ length: MAX_REFL }, () => new THREE.Vector3(0, 0, 0)) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uNear;
      uniform vec3 uFar;
      uniform vec3 uSheen;
      uniform vec3 uWarm;
      uniform vec3 uHaze;
      uniform vec3 uFlash;
      uniform vec4 uReflA[${MAX_REFL}];
      uniform vec3 uReflC[${MAX_REFL}];
      varying vec3 vWorld;

      void main() {
        float z = vWorld.z;
        float x = vWorld.x;
        float farK = clamp((40.0 - z) / 420.0, 0.0, 1.0);
        vec3 col = mix(uNear, uFar, pow(farK, 1.3));

        // 海面起伏
        float sw = sin(x * 0.32 + uTime * 0.55 + sin(z * 0.22 + uTime * 0.4) * 2.0);
        float w1 = sin(z * 0.5 + uTime * 1.0 + sin(x * 0.4 + uTime * 0.45) * 1.8 + sw * 0.7);
        float w2 = sin(z * 1.35 - uTime * 0.85 + x * 0.24 + w1 * 1.6);
        float w3 = sin(x * 0.72 - uTime * 0.35 + z * 0.2);
        float wave = w1 * 0.45 + w2 * 0.33 + w3 * 0.22;
        float hi = smoothstep(0.3, 1.0, wave);
        float flashL = dot(uFlash, vec3(0.3333));
        col += uSheen * hi * (0.045 + 0.13 * farK + 0.045 * flashL);

        // 岸线暖灯倒影：贴着地平线最强，向近处迅速淡出
        float shore = smoothstep(-300.0, -172.0, z) * exp(-max(z + 152.0, 0.0) * 0.025);
        float d1 = sin(x * 1.7 + uTime * 0.7 + sin(z * 0.55 + uTime * 0.5) * 2.1);
        float d2 = sin(x * 3.9 - uTime * 0.9 + z * 0.32 + d1 * 1.3);
        float ripA = 0.5 + 0.5 * sin(z * 2.8 + uTime * 1.45 + d1 * 1.7 + x * 0.12);
        float dash = smoothstep(0.12, 0.95, wave * 0.45 + ripA * 0.55) * smoothstep(0.05, 0.85, d2 * 0.5 + 0.5);
        col += uWarm * shore * dash * 0.7;

        // 烟花在水面的彩色倒影（窄条光柱，向地平线方向延伸，向镜头方向淡出）
        float rip = 0.5 + 0.5 * sin(z * 1.5 + uTime * 1.8 + sin(x * 0.8 + uTime * 0.9) * 2.4);
        float rip2 = 0.5 + 0.5 * sin(z * 3.3 - uTime * 1.2 + x * 0.25 + rip * 2.2);
        float sparkle = smoothstep(0.18, 0.95, rip * 0.55 + rip2 * 0.45 + wave * 0.22);
        vec3 refl = vec3(0.0);
        for (int i = 0; i < ${MAX_REFL}; i++) {
          vec4 a = uReflA[i];
          float dz = z - a.y;
          float spread = a.z * (1.0 + max(-dz, 0.0) * 0.014 + max(dz, 0.0) * 0.03);
          float dx = (x - a.x) / spread;
          float colMask = exp(-dx * dx * 1.7);
          float along = dz < 0.0 ? exp(dz * 0.0052) : exp(-dz * 0.2);
          refl += uReflC[i] * (colMask * along * (0.12 + 0.88 * sparkle) * a.w);
        }
        col += refl;

        // 远处海天交界雾化 + 烟花映亮
        col = mix(col, uHaze + uFlash * 0.16, smoothstep(0.86, 1.0, farK) * 0.78);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0, -450);
  scene.add(mesh);
  return mesh;
}

export function createWorld(scene) {
  const skyMat = createSky(scene);
  const starMat = createStars(scene);
  createMountains(scene);
  const bridge = createBridge(scene);
  const sea = createSea(scene);

  const CAM_Y = 3;
  const CAM_Z = 36;
  const lights = [];
  const seaU = sea.material.uniforms;
  const reflA = seaU.uReflA.value;
  const reflC = seaU.uReflC.value;
  const seaFlash = seaU.uFlash.value;
  const skyFlash = skyMat.uniforms.uFlash.value;

  return {
    // 注册一次烟花爆闪：照亮云层、雾气和海面倒影，随时间衰减
    addBurstLight({ pos, color, power = 1, spread = 26, life = 1.9 }) {
      if (!pos) return;
      const c = color && color.isColor ? color.clone() : new THREE.Color(color ?? '#ffd9a0');
      const h = Math.max(pos.y ?? 20, 0.6);
      const s = CAM_Y / (CAM_Y + h);
      lights.push({
        xr: (pos.x ?? 0) * s,
        zr: CAM_Z + s * ((pos.z ?? -80) - CAM_Z),
        spread: spread * 0.3,
        color: c,
        power,
        age: 0,
        life,
      });
      if (lights.length > 24) lights.shift();
    },

    update(time, dt = 0.016) {
      seaU.uTime.value = time;
      starMat.uniforms.uTime.value = time;
      skyMat.uniforms.uTime.value = time;
      bridge.update(time);

      for (let i = lights.length - 1; i >= 0; i--) {
        const l = lights[i];
        l.age += dt;
        if (l.age >= l.life) lights.splice(i, 1);
      }
      const scored = [];
      for (const l of lights) {
        const env = Math.exp(-l.age * 1.5) * (1 - smoothstep(l.life * 0.5, l.life, l.age));
        const inten = l.power * env;
        if (inten > 0.008) scored.push({ l, inten });
      }
      scored.sort((a, b) => b.inten - a.inten);
      for (let i = 0; i < MAX_REFL; i++) {
        if (i < scored.length) {
          const { l, inten } = scored[i];
          reflA[i].set(l.xr, l.zr, l.spread, Math.min(inten * 0.55, 0.85));
          reflC[i].set(l.color.r, l.color.g, l.color.b);
        } else {
          reflA[i].set(0, 0, 1, 0);
          reflC[i].set(0, 0, 0);
        }
      }
      let fr = 0;
      let fg = 0;
      let fb = 0;
      for (const { l, inten } of scored) {
        fr += l.color.r * inten;
        fg += l.color.g * inten;
        fb += l.color.b * inten;
      }
      const k = 0.18;
      const cap = 0.5;
      skyFlash.set(Math.min(fr * k, cap), Math.min(fg * k, cap), Math.min(fb * k, cap));
      seaFlash.copy(skyFlash);
    },
  };
}
