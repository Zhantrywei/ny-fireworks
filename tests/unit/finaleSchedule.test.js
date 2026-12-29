import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { TIMELINE, FINALE_SCHEDULE } from '../../src/config/show.js';
import { RECORD_FADE } from '../../src/config/recording.js';
import {
  computeFinaleAnchor,
  buildFinaleSchedule,
  shuffleWithRng,
  selectFinalePhotos,
} from '../../src/features/show/domain/finaleSchedule.js';

const F = TIMELINE.finaleLaunch;
const tail = TIMELINE.finaleReplayDelay + RECORD_FADE.duration + RECORD_FADE.holdBlack;

describe('show/domain/finaleSchedule', () => {
  it('computeFinaleAnchor 在 60 秒 BGM 下按目标总时长与收尾耗时计算锚点', () => {
    for (const duration of [60, 75, 90.5]) {
      const targetEnd = Math.min(FINALE_SCHEDULE.targetDuration, duration - FINALE_SCHEDULE.bgmEndGuard);
      const expected = Math.round(Math.max(F + 2, targetEnd - tail) * 1000) / 1000;
      assert.equal(computeFinaleAnchor(duration), expected);
    }
  });

  it('computeFinaleAnchor 对过短或非法 BGM 时长回退到目标时长并保证最小余量', () => {
    const fallbackTargetEnd = FINALE_SCHEDULE.targetDuration;
    const fallbackExpected = Math.round(Math.max(F + 2, fallbackTargetEnd - tail) * 1000) / 1000;
    assert.equal(computeFinaleAnchor(0), fallbackExpected);
    assert.equal(computeFinaleAnchor(Number.NaN), fallbackExpected);
    assert.equal(computeFinaleAnchor(Infinity), fallbackExpected);
    assert.equal(computeFinaleAnchor(10), Math.round(Math.max(F + 2, 10 - FINALE_SCHEDULE.bgmEndGuard - tail) * 1000) / 1000);
  });

  it('buildFinaleSchedule 对 1~20 张照片按单张/双张轮次均匀排期', () => {
    for (let count = 1; count <= 20; count++) {
      const sched = buildFinaleSchedule(count, 60);
      const expectedPerRound = count < FINALE_SCHEDULE.singlePhotoLimit ? 1 : 2;
      const expectedRounds = Math.ceil(count / expectedPerRound);
      assert.equal(sched.F, F);
      assert.equal(sched.perRound, expectedPerRound);
      assert.equal(sched.rounds, expectedRounds);
      assert.equal(sched.slotCount, Math.max(FINALE_SCHEDULE.minSlots, expectedRounds));
      assert.equal(sched.slotTimes.length, sched.slotCount);
      assert.equal(sched.slotTimes[0], F);
      assert.ok(Math.abs(sched.slotTimes[sched.slotCount - 1] - sched.anchor) < 1e-9);
      assert.equal(sched.photoSlotIndices.length, expectedRounds);
      for (let i = 0; i < sched.photoSlotIndices.length; i++) {
        const idx = sched.photoSlotIndices[i];
        assert.ok(Number.isInteger(idx) && idx >= 0 && idx < sched.slotCount);
        if (i > 0) assert.ok(idx >= sched.photoSlotIndices[i - 1]);
      }
      if (sched.slotCount === expectedRounds) {
        assert.deepEqual(sched.photoSlotIndices, Array.from({ length: expectedRounds }, (_, i) => i));
      } else if (expectedRounds === 1) {
        assert.deepEqual(sched.photoSlotIndices, [Math.floor((sched.slotCount - 1) / 2)]);
      }
    }
  });

  it('buildFinaleSchedule 在照片轮次超过最小时段数时让时段等于轮次', () => {
    const many = buildFinaleSchedule(20, 60);
    assert.equal(many.perRound, 2);
    assert.equal(many.rounds, 10);
    assert.equal(many.slotCount, Math.max(FINALE_SCHEDULE.minSlots, 10));
    if (many.slotCount === many.rounds) {
      assert.deepEqual(many.photoSlotIndices, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }
  });

  it('buildFinaleSchedule 对非法 BGM 时长回退到目标时长', () => {
    const sched = buildFinaleSchedule(5, Number.NaN);
    assert.equal(sched.bgmDuration, FINALE_SCHEDULE.targetDuration);
    assert.equal(sched.anchor, computeFinaleAnchor(FINALE_SCHEDULE.targetDuration));
  });

  it('selectFinalePhotos 支持按上传顺序、限制数量与随机顺序且不修改入参', () => {
    const photos = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
    assert.deepEqual(selectFinalePhotos(photos).map((p) => p.id), ['a', 'b', 'c', 'd']);
    assert.deepEqual(selectFinalePhotos(photos, { maxCount: 2 }).map((p) => p.id), ['a', 'b']);
    assert.deepEqual(selectFinalePhotos(photos, { maxCount: 20 }).map((p) => p.id), ['a', 'b', 'c', 'd']);
    assert.deepEqual(selectFinalePhotos([]), []);
    assert.deepEqual(selectFinalePhotos(null), []);

    const shuffled = selectFinalePhotos(photos, { order: 'random', rng: () => 0.5 });
    assert.notEqual(shuffled, photos);
    assert.deepEqual(shuffled.map((p) => p.id).sort(), ['a', 'b', 'c', 'd']);
    assert.deepEqual(photos.map((p) => p.id), ['a', 'b', 'c', 'd']);
    assert.deepEqual(selectFinalePhotos(photos, { order: 'random', maxCount: 2, rng: () => 0.5 }), shuffled.slice(0, 2));
  });

  it('shuffleWithRng 使用可注入随机源且不改动原数组', () => {
    const list = [1, 2, 3, 4];
    const first = shuffleWithRng(list, () => 0.99);
    assert.deepEqual(list, [1, 2, 3, 4]);
    assert.deepEqual(first, [1, 2, 3, 4]);
    const same = shuffleWithRng(list, () => 0);
    assert.deepEqual(same, [2, 3, 4, 1]);
    assert.deepEqual(list, [1, 2, 3, 4]);
    assert.notEqual(first, list);
  });
});
