import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseBeatsJson } from '../../src/features/media/domain/beatsParser.js';

describe('media/domain/beatsParser', () => {
  it('解析合法 JSON：清理非法值、排序去重、匹配强拍并计算 BPM', () => {
    const text = `\uFEFF${JSON.stringify({
      bpm: '',
      duration_sec: 12,
      beats_sec: ['1.5', 1.52, 1.0, 2.0, -1, 'x', null, 3.0],
      strong_beats_sec: [2.02, 1.5, 1.5, 99],
    })}`;
    const parsed = parseBeatsJson(text);
    assert.deepEqual(parsed.beats_sec, [1, 1.5, 2, 3]);
    assert.deepEqual(parsed.strong_beats_sec, [1.5, 2]);
    assert.equal(parsed.bpm, 90);
    assert.equal(parsed.duration_sec, 12);
  });

  it('提供 BGM 时长时截断超出时长的拍点并回填 duration_sec', () => {
    const text = JSON.stringify({ bpm: 120, duration_sec: 99, beats_sec: [0.5, 1, 2, 3], strong_beats_sec: [1, 3] });
    const parsed = parseBeatsJson(text, 2.02);
    assert.deepEqual(parsed.beats_sec, [0.5, 1, 2]);
    assert.deepEqual(parsed.strong_beats_sec, [1]);
    assert.equal(parsed.bpm, 120);
    assert.equal(parsed.duration_sec, 2.02);

    const untrimmed = parseBeatsJson(text, 0);
    assert.deepEqual(untrimmed.beats_sec, [0.5, 1, 2, 3]);
    assert.equal(untrimmed.duration_sec, 99);
  });

  it('缺少有效强拍时每 4 拍取 1 拍作为强拍', () => {
    const parsed = parseBeatsJson(JSON.stringify({ beats_sec: [1, 2, 3, 4, 5], strong_beats_sec: [99] }));
    assert.deepEqual(parsed.strong_beats_sec, [1, 5]);
    assert.equal(parsed.bpm, 60);
  });

  it('单个拍点且未提供 BPM 时 BPM 为 0', () => {
    const parsed = parseBeatsJson(JSON.stringify({ beats_sec: [1.25] }));
    assert.equal(parsed.bpm, 0);
    assert.deepEqual(parsed.beats_sec, [1.25]);
    assert.deepEqual(parsed.strong_beats_sec, [1.25]);
    assert.equal(parsed.duration_sec, 0);
  });

  it('对空内容、非法 JSON、字段缺失、无效拍点、超量及全部超出时长抛出明确错误', () => {
    assert.throws(() => parseBeatsJson(''), /beats\.json 内容为空/);
    assert.throws(() => parseBeatsJson('   '), /beats\.json 内容为空/);
    assert.throws(() => parseBeatsJson(null), /beats\.json 内容为空/);
    assert.throws(() => parseBeatsJson('{bad'), /beats\.json 不是有效的 JSON 文件/);
    assert.throws(() => parseBeatsJson('{"bpm":120}'), /缺少 beats_sec 拍点数组/);
    assert.throws(() => parseBeatsJson('{"beats_sec":[]}'), /没有有效的拍点/);
    assert.throws(() => parseBeatsJson('{"beats_sec":["x",-2]}'), /没有有效的拍点/);
    assert.throws(
      () => parseBeatsJson(JSON.stringify({ beats_sec: [1, 2, 3] }), Infinity, { maxBeats: 2 }),
      /拍点过多（最多 2 个）/,
    );
    assert.throws(() => parseBeatsJson(JSON.stringify({ beats_sec: [80, 81] }), 60), /都超出了 BGM 时长/);
  });
});
