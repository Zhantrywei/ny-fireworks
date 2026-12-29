import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildBeatPlan } from '../../src/features/show/domain/beatPlan.js';

const beatCfg = {
  enabled: true,
  strong: { launchDur: 0.5, x: [10, 10], y: [20, 20], z: [-50, -50], power: 1.1, scale: 1.2, types: ['s1', 's2'], palettes: ['p1', 'p2'] },
  normal: { launchDur: 0.4, x: [4, 8], y: [12, 12], z: [-30, -30], power: 0.8, scale: 0.9, types: ['n1', 'n2'] },
  openingQuietUntil: 1,
  closingAvoidBefore: 1.5,
  closingAvoidAfter: 1,
  thanksQuietBefore: 2,
  endMargin: 1,
};

const beats = {
  beats_sec: [0.5, 1.5, 2.0, 3.0, 4.0, 8.6, 9.5, 10.9, 11.2, 13.5, 15.5],
  strong_beats_sec: [2.0, 4.0, 99],
};

describe('show/domain/beatPlan', () => {
  it('按拍点生成发射计划，跳过开场静默、收尾齐放、感谢词与结尾余量区间', () => {
    const plan = buildBeatPlan({
      beats,
      beatCfg,
      burstXScale: 0.5,
      showEnd: 16,
      closingAt: 10,
      thanksAt: 15,
      rng: () => 0.25,
      palette: ['pink', 'gold', 'blue'],
    });
    assert.deepEqual(
      plan.map((p) => p.type),
      ['n1', 's1', 'n1', 's2', 'n1'],
    );
    assert.deepEqual(
      plan.map((p) => p.launchAt),
      [1.5 - 0.4, 2.0 - 0.5, 3.0 - 0.4, 4.0 - 0.5, 11.2 - 0.4],
    );
    // 普通烟花使用随机类型/配色/位置，强拍按序号轮换类型与配色
    assert.equal(plan[0].opts.palette, 'pink');
    assert.equal(plan[1].opts.palette, 'p1');
    assert.equal(plan[3].opts.palette, 'p2');
    // 左右侧由原始拍点序号奇偶决定（被过滤掉的拍点仍占原序号）
    assert.equal(plan[0].pos[0], 1 * (4 + 0.25 * 4) * 0.5);
    assert.equal(plan[1].pos[0], -1 * 10 * 0.5);
    assert.equal(plan[2].pos[0], 1 * (4 + 0.25 * 4) * 0.5);
    assert.equal(plan[3].pos[0], -1 * 10 * 0.5);
    assert.equal(plan[4].pos[0], -1 * (4 + 0.25 * 4) * 0.5);
    assert.deepEqual(plan.map((p) => p.pos[1]), [12, 20, 12, 20, 12]);
    assert.deepEqual(plan.map((p) => p.pos[2]), [-30, -50, -30, -50, -30]);
    assert.deepEqual(plan[1].opts, { palette: 'p1', launchDur: 0.5, power: 1.1, scale: 1.2 });
    assert.deepEqual(plan[0].opts, { palette: 'pink', launchDur: 0.4, power: 0.8, scale: 0.9 });
  });

  it('强拍按 0.02 秒容差匹配且缺失时不影响普通拍', () => {
    const plan = buildBeatPlan({
      beats: { beats_sec: [2, 3, 4], strong_beats_sec: [2.015, 4.03] },
      beatCfg,
      showEnd: 10,
      closingAt: 20,
      rng: () => 0,
      palette: ['white'],
    });
    assert.deepEqual(plan.map((p) => p.type), ['s1', 'n1', 'n1']);
  });

  it('关闭节拍烟花或缺少 beats_sec 时返回空计划', () => {
    assert.deepEqual(
      buildBeatPlan({ beats, beatCfg: { ...beatCfg, enabled: false }, showEnd: 16, closingAt: 10 }),
      [],
    );
    assert.deepEqual(buildBeatPlan({ beats: null, beatCfg, showEnd: 16, closingAt: 10 }), []);
    assert.deepEqual(buildBeatPlan({ beats: { beats_sec: [] }, beatCfg, showEnd: 16, closingAt: 10 }), []);
  });

  it('不传 thanksAt 时不启用感谢词静默区间，默认配色表可正常取色', () => {
    const plan = buildBeatPlan({
      beats: { beats_sec: [2], strong_beats_sec: [] },
      beatCfg: { ...beatCfg, thanksQuietBefore: 100 },
      showEnd: 200,
      closingAt: 150,
      rng: () => 0,
    });
    assert.equal(plan.length, 1);
    assert.equal(typeof plan[0].opts.palette, 'string');
  });
});
