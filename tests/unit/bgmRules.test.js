import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateBgmFile,
  validateBeatsFile,
  validateDecodedBgm,
  clampVolumeScale,
  clampVolumePercent,
} from '../../src/features/media/domain/bgmRules.js';
import { mediaErrorMessage } from '../../src/features/media/domain/mediaErrors.js';

const limits = { maxBgmBytes: 2048, minBgmDuration: 55, maxBgmVolumeScale: 3 };

describe('media/domain/bgmRules', () => {
  it('validateBgmFile 校验空文件、音频类型与大小', () => {
    assert.throws(() => validateBgmFile(null, limits), /BGM 文件为空/);
    assert.throws(() => validateBgmFile({ size: 0 }, limits), /BGM 文件为空/);
    assert.throws(() => validateBgmFile({ size: 10, type: 'text/plain', name: 'a.txt' }, limits), /请选择 MP3/);
    assert.doesNotThrow(() => validateBgmFile({ size: 2048, type: 'audio/mpeg', name: 'a.mp3' }, limits));
    assert.doesNotThrow(() => validateBgmFile({ size: 10, type: '', name: 'song.WAV' }, limits));
    assert.throws(
      () => validateBgmFile({ size: 2049, type: 'audio/mpeg', name: 'a.mp3' }, limits),
      /BGM 文件不能超过 \d+MB/,
    );
  });

  it('validateBeatsFile 要求非空 json 文件', () => {
    assert.throws(() => validateBeatsFile(null), /beats\.json 文件为空/);
    assert.throws(() => validateBeatsFile({ size: 0, name: 'a.json' }), /beats\.json 文件为空/);
    assert.throws(() => validateBeatsFile({ size: 10, type: 'text/plain', name: 'a.txt' }), /请选择 \.json/);
    assert.doesNotThrow(() => validateBeatsFile({ size: 10, type: '', name: 'a.JSON' }));
    assert.doesNotThrow(() => validateBeatsFile({ size: 10, type: 'application/json', name: 'a.txt' }));
  });

  it('validateDecodedBgm 校验解码结果与最短时长', () => {
    assert.throws(() => validateDecodedBgm(null, limits), /BGM 解码失败/);
    assert.throws(() => validateDecodedBgm({ duration: Number.NaN }, limits), /BGM 解码失败/);
    assert.throws(() => validateDecodedBgm({ duration: 0 }, limits), /BGM 解码失败/);
    assert.throws(() => validateDecodedBgm({ duration: 54.96 }, limits), /BGM 时长过短（55\.0s）/);
    assert.doesNotThrow(() => validateDecodedBgm({ duration: 55 }, limits));
  });

  it('音量换算与限幅保持 0~max 区间', () => {
    assert.equal(clampVolumeScale(Number.NaN, 3), 1);
    assert.equal(clampVolumeScale(Infinity, 3), 1);
    assert.equal(clampVolumeScale(-1, 3), 0);
    assert.equal(clampVolumeScale(2.5, 3), 2.5);
    assert.equal(clampVolumeScale('4', 3), 3);
    assert.equal(clampVolumeScale('1.5', 3), 1.5);

    assert.equal(clampVolumePercent('abc', 3), null);
    assert.equal(clampVolumePercent(Infinity, 3), null);
    assert.equal(clampVolumePercent(123.6, 3), 124);
    assert.equal(clampVolumePercent(999, 3), 300);
    assert.equal(clampVolumePercent(-5, 3), 0);
  });

  it('mediaErrorMessage 将配额错误转换为存储空间提示', () => {
    assert.equal(mediaErrorMessage({ name: 'QuotaExceededError' }), '浏览器本地存储空间不足，请删除部分照片或音乐后重试');
    assert.equal(mediaErrorMessage({ message: 'Quota exceeded' }), '浏览器本地存储空间不足，请删除部分照片或音乐后重试');
    assert.equal(mediaErrorMessage(new Error('自定义错误')), '自定义错误');
    assert.equal(mediaErrorMessage(null), '操作失败，请重试');
    assert.equal(mediaErrorMessage({}, '兜底'), '兜底');
  });
});
