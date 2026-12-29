import * as THREE from 'three';

const MAX_SPARKS = 4200;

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
  gl_PointSize = max(1.0, aData.x * uHeight / (2.0 * uTanHalfFov * max(-mv.z, 0.5)));
}
`;

const FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float fall = pow(1.0 - r, 1.9);
  float core = smoothstep(0.5, 0.0, r);
  vec3 rgb = vColor * (0.75 + 0.55 * core) + vec3(1.0) * core * 0.08;
  gl_FragColor = vec4(rgb, fall * vAlpha);
}
`;

const WARM = new THREE.Color('#ffd9a0');

// 负责升空的烟花弹 + 尾迹火花（CPU 模拟，容量固定）
export class RocketSystem {
  constructor(scene) {
    this.rockets = [];
    this.sparks = [];

    const geo = new THREE.BufferGeometry();
    this.posArr = new Float32Array(MAX_SPARKS * 3);
    this.colArr = new Float32Array(MAX_SPARKS * 3);
    this.dataArr = new Float32Array(MAX_SPARKS * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(this.posArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.colArr, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aData', new THREE.BufferAttribute(this.dataArr, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setDrawRange(0, 0);
    this.geometry = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uHeight: { value: 1080 },
        uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(22.5)) },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setViewport(heightPx, tanHalfFov) {
    this.material.uniforms.uHeight.value = heightPx;
    this.material.uniforms.uTanHalfFov.value = tanHalfFov;
  }

  launch({
    start,
    end,
    dur = 0.8,
    color = WARM,
    sparkRate = 110,
    sparkSize = 0.48,
    headSize = 1.4,
    sparkLife = [0.32, 0.72],
    sparkJitter = 1.0,
    sparkGravity = 1.5,
    arcX = 0,
    onDone = null,
  }) {
    this.rockets.push({
      start: start.clone(),
      end: end.clone(),
      pos: start.clone(),
      dur,
      t: 0,
      color: color.clone(),
      sparkRate,
      sparkSize,
      headSize,
      sparkLife,
      sparkJitter,
      sparkGravity,
      arcX,
      emit: 0,
      onDone,
    });
  }

  clear() {
    this.rockets.length = 0;
    this.sparks.length = 0;
    this.geometry.setDrawRange(0, 0);
  }

  spawnSpark(x, y, z, vx, vy, vz, size, r, g, b, life, gravity, drag) {
    if (this.sparks.length >= MAX_SPARKS) return;
    this.sparks.push({ x, y, z, vx, vy, vz, size, r, g, b, life, maxLife: life, gravity, drag });
  }

  update(dt) {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.t += dt;
      const k = Math.min(r.t / r.dur, 1);
      const e = 1 - (1 - k) * (1 - k); // 减速上升，模拟接近弹道顶点
      r.pos.lerpVectors(r.start, r.end, e);
      if (r.arcX) r.pos.x += Math.sin(Math.PI * k) * r.arcX;

      // 弹头亮点
      this.spawnSpark(r.pos.x, r.pos.y, r.pos.z, 0, 0, 0, r.headSize, 0.86, 0.74, 0.56, 0.03, 0, 0);

      // 尾迹
      r.emit += dt * r.sparkRate;
      const j = r.sparkJitter;
      while (r.emit >= 1) {
        r.emit -= 1;
        const warm = Math.random() < 0.65;
        const br = 0.75 + Math.random() * 0.5;
        this.spawnSpark(
          r.pos.x + (Math.random() - 0.5) * 0.25,
          r.pos.y + (Math.random() - 0.5) * 0.25,
          r.pos.z + (Math.random() - 0.5) * 0.25,
          (Math.random() - 0.5) * j,
          (Math.random() - 0.5) * j - 0.25,
          (Math.random() - 0.5) * j * 0.4,
          r.sparkSize * (0.6 + Math.random() * 0.8),
          (warm ? WARM.r : r.color.r) * br,
          (warm ? WARM.g : r.color.g) * br,
          (warm ? WARM.b : r.color.b) * br,
          r.sparkLife[0] + Math.random() * (r.sparkLife[1] - r.sparkLife[0]),
          r.sparkGravity,
          0.9,
        );
      }

      if (k >= 1) {
        this.rockets.splice(i, 1);
        if (r.onDone) r.onDone(r.pos.clone());
      }
    }

    let n = 0;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.sparks[i] = this.sparks[this.sparks.length - 1];
        this.sparks.pop();
        continue;
      }
      const dragF = Math.exp(-s.drag * dt);
      s.vx *= dragF;
      s.vy = s.vy * dragF - s.gravity * dt;
      s.vz *= dragF;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt;

      const o = n * 3;
      this.posArr[o] = s.x;
      this.posArr[o + 1] = s.y;
      this.posArr[o + 2] = s.z;
      this.colArr[o] = s.r;
      this.colArr[o + 1] = s.g;
      this.colArr[o + 2] = s.b;
      const d = n * 2;
      this.dataArr[d] = s.size;
      this.dataArr[d + 1] = Math.pow(s.life / s.maxLife, 1.15);
      n++;
    }

    const geo = this.geometry;
    geo.setDrawRange(0, n);
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aColor.needsUpdate = true;
    geo.attributes.aData.needsUpdate = true;
  }
}
