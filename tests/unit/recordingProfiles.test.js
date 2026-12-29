import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RECORD_PROFILES, MIME_CANDIDATES } from '../../src/config/recording.js';
import {
  resolveRecordingMode,
  targetLayoutForMode,
  resolveRecordProfile,
  recordingStagePixelSize,
  recordingCssSize,
  pickMimeType,
  is4kOptIn,
} from '../../src/features/recording/domain/profiles.js';

describe('recording/domain/profiles', () => {
  it('录制方向与目标舞台布局映射', () => {
    assert.equal(resolveRecordingMode('portrait'), 'portrait');
    assert.equal(resolveRecordingMode('rotated'), 'rotated');
    assert.equal(resolveRecordingMode('landscape'), 'landscape');
    assert.equal(resolveRecordingMode('unknown'), 'landscape');
    assert.equal(targetLayoutForMode('portrait'), 'portrait');
    assert.equal(targetLayoutForMode('landscape'), 'landscape');
    assert.equal(targetLayoutForMode('rotated'), 'landscape');
  });

  it('三方向 × 三档位共 9 个配置均可解析，非法档位回退 hd', () => {
    assert.equal(Object.keys(RECORD_PROFILES).length, 9);
    assert.equal(resolveRecordProfile('landscape', 'hd'), RECORD_PROFILES.hd);
    assert.equal(resolveRecordProfile('landscape', 'qhd'), RECORD_PROFILES.qhd);
    assert.equal(resolveRecordProfile('landscape', '4k'), RECORD_PROFILES.uhd);
    assert.equal(resolveRecordProfile('portrait', 'hd'), RECORD_PROFILES.portraitHd);
    assert.equal(resolveRecordProfile('portrait', 'qhd'), RECORD_PROFILES.portraitQhd);
    assert.equal(resolveRecordProfile('portrait', '4k'), RECORD_PROFILES.portraitUhd);
    assert.equal(resolveRecordProfile('rotated', 'hd'), RECORD_PROFILES.rotatedHd);
    assert.equal(resolveRecordProfile('rotated', 'qhd'), RECORD_PROFILES.rotatedQhd);
    assert.equal(resolveRecordProfile('rotated', '4k'), RECORD_PROFILES.rotatedUhd);
    assert.equal(resolveRecordProfile('landscape', 'bogus'), RECORD_PROFILES.hd);
    assert.equal(resolveRecordProfile('other', '4k'), RECORD_PROFILES.uhd);
  });

  it('4K 档位只通过 ?rec4k=1 开启', () => {
    assert.equal(is4kOptIn(''), false);
    assert.equal(is4kOptIn('?rec4k=0'), false);
    assert.equal(is4kOptIn('?foo=1&rec4k=1'), true);
    assert.equal(is4kOptIn('rec4k=1'), true);
  });

  it('录制舞台渲染像素按档位超采样与旋转模式计算', () => {
    assert.deepEqual(recordingStagePixelSize(RECORD_PROFILES.hd), { baseW: 1920, baseH: 1080, width: 3840, height: 2160 });
    assert.deepEqual(recordingStagePixelSize(RECORD_PROFILES.qhd), { baseW: 2560, baseH: 1440, width: 2560, height: 1440 });
    assert.deepEqual(recordingStagePixelSize(RECORD_PROFILES.uhd), { baseW: 3840, baseH: 2160, width: 3840, height: 2160 });
    assert.deepEqual(recordingStagePixelSize(RECORD_PROFILES.portraitHd), {
      baseW: 1080,
      baseH: 1920,
      width: 1080,
      height: 1920,
    });
    assert.deepEqual(recordingStagePixelSize(RECORD_PROFILES.rotatedHd), {
      baseW: 1920,
      baseH: 1080,
      width: 3840,
      height: 2160,
    });
    assert.deepEqual(recordingStagePixelSize(RECORD_PROFILES.rotatedQhd), {
      baseW: 2560,
      baseH: 1440,
      width: 2560,
      height: 1440,
    });
  });

  it('录制 CSS 尺寸优先使用舞台方框，缺省时按档位方向回退', () => {
    assert.deepEqual(recordingCssSize(RECORD_PROFILES.hd, { w: 1280, h: 720 }), { w: 1280, h: 720 });
    assert.deepEqual(recordingCssSize(RECORD_PROFILES.hd, null), { w: 1920, h: 1080 });
    assert.deepEqual(recordingCssSize(RECORD_PROFILES.portraitQhd, {}), { w: 1440, h: 2560 });
    assert.deepEqual(recordingCssSize(RECORD_PROFILES.rotatedHd, null), { w: 1920, h: 1080 });
  });

  it('MIME 选择按候选顺序取第一个受支持格式', () => {
    assert.equal(pickMimeType(MIME_CANDIDATES, () => true), MIME_CANDIDATES[0]);
    assert.equal(pickMimeType(MIME_CANDIDATES, (mime) => mime === 'video/webm'), 'video/webm');
    assert.equal(pickMimeType(MIME_CANDIDATES, () => false), '');
    assert.equal(pickMimeType(['a', 'b'], (mime) => mime === 'b'), 'b');
    assert.equal(pickMimeType(['a'], () => false), '');
  });
});
