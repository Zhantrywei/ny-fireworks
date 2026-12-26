import * as THREE from 'three';
import { mulberry32 } from '../patterns.js';

const VERTEX_SHADER = /* glsl */ `
uniform float uTime;
uniform vec3 uOrigin;
uniform vec3 uScale;
uniform float uBounce;
uniform float uConvergeStart;
uniform float uConvergeDur;
uniform float uHoldEnd;
uniform float uDissolveDur;
uniform float uGravity;
uniform float uShimmer;
uniform float uBrightness;
uniform float uBurstDrag;
uniform float uHeight;
uniform float uTanHalfFov;
uniform float uTwinkle;
uniform float uColorJitter;

attribute vec3 aColor;
attribute vec3 aBurst;
attribute vec3 aDrift;
attribute vec4 aSeed;
attribute float aSize;
attribute float aAlpha;

varying vec3 vColor;
varying float vAlpha;

void main() {
  float t = uTime;

  // 爆炸瞬间向外飞散（带阻力）
  float bt = max(t, 0.0);
  vec3 scatter = aBurst * (1.0 - exp(-uBurstDrag * bt)) / uBurstDrag;

  // 错峰聚合成目标图案
  float cs = uConvergeStart + aSeed.x * 0.28;
  float cd = uConvergeDur * (0.82 + 0.36 * aSeed.x);
  float k = clamp((t - cs) / cd, 0.0, 1.0);
  float e = 1.0 - pow(1.0 - k, 3.0);

  vec3 target = position * uScale;
  float tf = 3.0 + aSeed.z * 3.0;
  target += vec3(
    sin(t * tf + aSeed.y * 40.0),
    cos(t * (2.6 + aSeed.w * 3.0) + aSeed.z * 30.0),
    sin(t * 2.0 + aSeed.w * 20.0)
  ) * uShimmer * (0.55 + 0.9 * aSeed.y);
  target.y += uBounce;

  vec3 p = mix(uOrigin + scatter, uOrigin + target, e);

  // 消散：向外漂移 + 下坠
  float d = clamp((t - uHoldEnd) / uDissolveDur, 0.0, 1.0);
  float dd = d * uDissolveDur;
  p += aDrift * (dd * (0.35 + dd * 0.55));
  p.y -= 0.5 * uGravity * dd * dd * (0.55 + aSeed.w * 0.9);

  float a0 = smoothstep(0.03, 0.2, t);
  float alpha = a0 * a0;
  alpha *= 1.0 - smoothstep(0.0, 1.0, d);
  float tw = 0.7 + 0.3 * sin(t * (9.0 + 11.0 * aSeed.z) + aSeed.y * 50.0);
  alpha *= mix(1.0, mix(0.58, 1.0, tw), uTwinkle);

  // 聚合成形瞬间的闪光 + 起爆闪
  float arriveT = cs + cd;
  float hit = t > arriveT ? exp(-(t - arriveT) * 5.5) : 0.0;
  float flash = exp(-bt * 7.0);

  vColor = aColor * uBrightness * (1.0 - 0.5 * uColorJitter + uColorJitter * aSeed.y) * (1.0 + 0.28 * hit + 0.12 * flash);
  vAlpha = alpha * aAlpha;

  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float sizeTw = mix(0.75, tw, uTwinkle);
  gl_PointSize = max(
    1.0,
    aSize * (0.86 + 0.24 * sizeTw + 0.2 * hit + 0.08 * flash) * uHeight / (2.0 * uTanHalfFov * max(-mv.z, 0.5))
  );
}
`;

const FRAGMENT_SHADER = /* glsl */ `
uniform float uFalloff;
uniform float uCoreGain;
uniform float uCoreAdd;
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  if (r > 1.0) discard;
  float fall = pow(1.0 - r, uFalloff);
  float core = smoothstep(0.55, 0.0, r);
  vec3 rgb = vColor * (0.72 + uCoreGain * core) + vec3(1.0) * core * uCoreAdd;
  gl_FragColor = vec4(rgb, fall * vAlpha);
}
`;

export class ShapeFirework {
  constructor(pattern, opts = {}) {
    const {
      origin = new THREE.Vector3(),
      convergeStart = 0.16,
      convergeDur = 0.85,
      holdEnd = 3.2,
      dissolveDur = 1.6,
      gravity = 2.0,
      driftSpeed = 1.0,
      shimmer = 0.05,
      brightness = 1.15,
      sizeFactor = 1.9,
      burstSpeed = [4.5, 10.5],
      burstDrag = 2.6,
      blending = THREE.AdditiveBlending,
      twinkle = 1,
      colorJitter = 0.56,
      sizeJitter = 0.3,
      falloff = 1.8,
      coreGain = 0.55,
      coreAdd = 0.1,
      renderOrder = 0,
      seed = (Date.now() & 0xffff) + (Math.random() * 0xffff),
    } = opts;

    const n = pattern.count;
    const rand = mulberry32(seed);
    const burst = new Float32Array(n * 3);
    const drift = new Float32Array(n * 3);
    const seeds = new Float32Array(n * 4);
    const sizes = new Float32Array(n);

    for (let i = 0; i < n; i++) {
      const u = rand() * 2 - 1;
      const phi = rand() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const sp = burstSpeed[0] + (burstSpeed[1] - burstSpeed[0]) * rand();
      burst[i * 3] = Math.cos(phi) * s * sp;
      burst[i * 3 + 1] = u * sp;
      burst[i * 3 + 2] = Math.sin(phi) * s * sp * 0.6;

      const u2 = rand() * 2 - 1;
      const phi2 = rand() * Math.PI * 2;
      const s2 = Math.sqrt(1 - u2 * u2);
      const dsp = driftSpeed * (0.35 + rand() * 1.25);
      drift[i * 3] = Math.cos(phi2) * s2 * dsp;
      drift[i * 3 + 1] = (u2 * 0.6 + 0.25) * dsp;
      drift[i * 3 + 2] = Math.sin(phi2) * s2 * dsp * 0.4;

      seeds[i * 4] = rand();
      seeds[i * 4 + 1] = rand();
      seeds[i * 4 + 2] = rand();
      seeds[i * 4 + 3] = rand();
      sizes[i] = pattern.cellWorld * sizeFactor * (1 - 0.5 * sizeJitter + sizeJitter * rand());
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(pattern.positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(pattern.colors, 3));
    geometry.setAttribute('aBurst', new THREE.BufferAttribute(burst, 3));
    geometry.setAttribute('aDrift', new THREE.BufferAttribute(drift, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(pattern.alphas ?? new Float32Array(n).fill(1), 1),
    );

    const uniforms = {
      uTime: { value: 0 },
      uOrigin: { value: origin.clone() },
      uScale: { value: new THREE.Vector3(1, 1, 1) },
      uBounce: { value: 0 },
      uConvergeStart: { value: convergeStart },
      uConvergeDur: { value: convergeDur },
      uHoldEnd: { value: holdEnd },
      uDissolveDur: { value: dissolveDur },
      uGravity: { value: gravity },
      uShimmer: { value: shimmer },
      uBrightness: { value: brightness },
      uBurstDrag: { value: burstDrag },
      uHeight: { value: 1080 },
      uTanHalfFov: { value: Math.tan(THREE.MathUtils.degToRad(22.5)) },
      uTwinkle: { value: twinkle },
      uColorJitter: { value: colorJitter },
      uFalloff: { value: falloff },
      uCoreGain: { value: coreGain },
      uCoreAdd: { value: coreAdd },
    };

    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending,
    });

    this.points = new THREE.Points(geometry, material);
    this.points.frustumCulled = false;
    this.points.renderOrder = renderOrder;
    this.uniforms = uniforms;
    this.material = material;
    this.geometry = geometry;
    this.holdEnd = holdEnd;
    this.dissolveDur = dissolveDur;
    this.time = 0;
    this.alive = true;
  }

  update(dt) {
    this.time += dt;
    this.uniforms.uTime.value = this.time;
    if (this.time > this.holdEnd + this.dissolveDur + 0.25) this.alive = false;
  }

  setViewport(heightPx, tanHalfFov) {
    this.uniforms.uHeight.value = heightPx;
    this.uniforms.uTanHalfFov.value = tanHalfFov;
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}
