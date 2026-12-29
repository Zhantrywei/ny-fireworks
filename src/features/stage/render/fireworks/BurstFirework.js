import * as THREE from 'three';

// 共用片元着色器：星点 / 拖尾都按颜色 × 透明度做加法混合
const FRAGMENT_ADDITIVE = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  gl_FragColor = vec4(vColor, vAlpha);
}
`;

const POINT_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uLife;
uniform float uDrag;
uniform float uGravity;
uniform float uBrightness;
uniform float uHeight;
uniform float uTanHalfFov;
uniform vec3 uOrigin;

attribute vec3 aColor;
attribute vec3 aSeed;
attribute float aSize;

varying vec3 vColor;
varying float vAlpha;

vec3 burstPos(float t) {
  float tt = max(t, 0.0);
  float f = (1.0 - exp(-uDrag * tt)) / uDrag;
  vec3 p = uOrigin + position * f;
  p.y -= 0.5 * uGravity * tt * tt;
  return p;
}

void main() {
  float t = uTime;
  float life = uLife * (0.65 + 0.7 * aSeed.x);
  float k = clamp(t / life, 0.0, 1.0);
  vec3 p = burstPos(t);

  float flash = exp(-t * 9.0);
  float alpha = pow(1.0 - k, 1.25) * smoothstep(0.0, 0.03, t);
  float tw = 0.62 + 0.38 * sin(t * (10.0 + 18.0 * aSeed.y) + aSeed.x * 60.0);
  float crackle = smoothstep(0.1, 0.8, sin(t * (26.0 + 34.0 * aSeed.y) + aSeed.z * 120.0));
  alpha *= mix(tw, crackle, step(0.8, aSeed.z) * smoothstep(0.15, 0.5, k));

  vColor = aColor * uBrightness * (1.0 + 1.5 * flash);
  vAlpha = alpha;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float grow = 1.0 - exp(-t * 22.0);
  gl_PointSize = max(
    1.0,
    aSize * (0.5 + 0.65 * (1.0 - k)) * (0.45 + 0.55 * grow) * (1.0 + 0.7 * flash)
      * uHeight / (2.0 * uTanHalfFov * max(-mv.z, 0.5))
  );
}
`;

const LINE_VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform float uLife;
uniform float uDrag;
uniform float uGravity;
uniform float uBrightness;
uniform vec3 uOrigin;

attribute vec3 aColor;
attribute vec3 aSeed;
attribute float aTrail;
attribute float aEnd;

varying vec3 vColor;
varying float vAlpha;

vec3 burstPos(float t) {
  float tt = max(t, 0.0);
  float f = (1.0 - exp(-uDrag * tt)) / uDrag;
  vec3 p = uOrigin + position * f;
  p.y -= 0.5 * uGravity * tt * tt;
  return p;
}

void main() {
  float t = uTime;
  float life = uLife * (0.65 + 0.7 * aSeed.x);
  float k = clamp(t / life, 0.0, 1.0);
  vec3 head = burstPos(t);
  vec3 tail = burstPos(t - aTrail);
  vec3 p = mix(head, tail, aEnd);

  float flash = exp(-t * 9.0);
  float alpha = pow(1.0 - k, 1.35) * smoothstep(0.0, 0.03, t);
  float tw = 0.62 + 0.38 * sin(t * (10.0 + 18.0 * aSeed.y) + aSeed.x * 60.0);
  float crackle = smoothstep(0.1, 0.8, sin(t * (26.0 + 34.0 * aSeed.y) + aSeed.z * 120.0));
  alpha *= mix(tw, crackle, step(0.8, aSeed.z) * smoothstep(0.15, 0.5, k));
  alpha *= 1.0 - aEnd * (0.55 + 0.45 * aEnd);

  vColor = aColor * uBrightness * (1.0 + 1.3 * flash);
  vAlpha = alpha * 0.85;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
}
`;

const POINT_FRAGMENT_SHADER = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float fall = pow(1.0 - r, 1.9);
  float core = smoothstep(0.55, 0.0, r);
  vec3 rgb = vColor * (0.72 + 0.5 * core) + vec3(1.0) * core * 0.16;
  gl_FragColor = vec4(rgb, fall * vAlpha);
}
`;

export class BurstFirework {
  constructor({
    origin,
    velocities,
    colors,
    sizes,
    seeds,
    trails,
    count,
    life = 1.9,
    drag = 1.7,
    gravity = 2.4,
    brightness = 1.25,
  }) {
    this.uniforms = {
      uTime: { value: 0 },
      uOrigin: { value: origin.clone() },
      uLife: { value: life },
      uDrag: { value: drag },
      uGravity: { value: gravity },
      uBrightness: { value: brightness },
      uHeight: { value: 1080 },
      uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(22.5)) },
    };

    // 亮头
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(velocities, 3));
    pGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.pointMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: POINT_VERTEX_SHADER,
      fragmentShader: POINT_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.pointGeometry = pGeo;
    const points = new THREE.Points(pGeo, this.pointMaterial);
    points.frustumCulled = false;

    // 拖尾：每颗粒子 2 个顶点（头、尾）
    const n = count;
    const lPos = new Float32Array(n * 6);
    const lCol = new Float32Array(n * 6);
    const lSeed = new Float32Array(n * 6);
    const lTrail = new Float32Array(n * 2);
    const lEnd = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 2; k++) {
        const d3 = (i * 2 + k) * 3;
        lPos[d3] = velocities[i * 3];
        lPos[d3 + 1] = velocities[i * 3 + 1];
        lPos[d3 + 2] = velocities[i * 3 + 2];
        lCol[d3] = colors[i * 3];
        lCol[d3 + 1] = colors[i * 3 + 1];
        lCol[d3 + 2] = colors[i * 3 + 2];
        lSeed[d3] = seeds[i * 3];
        lSeed[d3 + 1] = seeds[i * 3 + 1];
        lSeed[d3 + 2] = seeds[i * 3 + 2];
        lTrail[i * 2 + k] = trails ? trails[i] : 0.2;
        lEnd[i * 2 + k] = k;
      }
    }
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
    lGeo.setAttribute('aColor', new THREE.BufferAttribute(lCol, 3));
    lGeo.setAttribute('aSeed', new THREE.BufferAttribute(lSeed, 3));
    lGeo.setAttribute('aTrail', new THREE.BufferAttribute(lTrail, 1));
    lGeo.setAttribute('aEnd', new THREE.BufferAttribute(lEnd, 1));
    this.lineMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: LINE_VERTEX_SHADER,
      fragmentShader: FRAGMENT_ADDITIVE,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    this.lineGeometry = lGeo;
    const lines = new THREE.LineSegments(lGeo, this.lineMaterial);
    lines.frustumCulled = false;

    this.group = new THREE.Group();
    this.group.add(lines, points);
    this.points = this.group;
    this.life = life;
    this.count = count;
    this.time = 0;
    this.alive = true;
  }

  update(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (this.time > this.life * 1.35 + 0.15) this.alive = false;
  }

  setViewport(heightPx, tanHalfFov) {
    this.uniforms.uHeight.value = heightPx;
    this.uniforms.uTanHalfFov.value = tanHalfFov;
  }

  dispose() {
    this.pointGeometry.dispose();
    this.lineGeometry.dispose();
    this.pointMaterial.dispose();
    this.lineMaterial.dispose();
  }
}
