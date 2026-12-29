import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { pickThemeIndex } from '../../src/features/show/domain/themePicker.js';

describe('show/domain/themePicker', () => {
  it('主题数为 0 或非法时返回 -1', () => {
    assert.equal(pickThemeIndex(0, -1), -1);
    assert.equal(pickThemeIndex(-3, 1), -1);
    assert.equal(pickThemeIndex(Number.NaN, 1), -1);
  });

  it('首次抽取在全部主题中随机选择', () => {
    assert.equal(pickThemeIndex(1, -1, () => 0.9), 0);
    assert.equal(pickThemeIndex(4, -1, () => 0), 0);
    assert.equal(pickThemeIndex(4, -1, () => 0.5), 2);
    assert.equal(pickThemeIndex(4, -1, () => 0.999), 3);
    assert.equal(pickThemeIndex(4, -5, () => 0.5), 2);
  });

  it('后续抽取不会与上一次连续重复', () => {
    for (let last = 0; last < 4; last++) {
      for (const r of [0, 0.01, 0.33, 0.5, 0.99]) {
        const next = pickThemeIndex(4, last, () => r);
        assert.ok(next >= 0 && next < 4);
        assert.notEqual(next, last);
        const expected = (last + 1 + Math.floor(r * 3)) % 4;
        assert.equal(next, expected);
      }
    }
  });
});
