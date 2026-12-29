import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMusicName,
  deriveStartState,
  evaluateShowReadiness,
} from '../../src/features/media/domain/startState.js';

const limits = { maxPhotos: 20 };

function input(overrides = {}) {
  return {
    mediaReady: true,
    photoBusy: false,
    musicBusy: false,
    photoCount: 1,
    pendingBgm: null,
    pendingBeats: null,
    customMusic: null,
    ...overrides,
  };
}

const longName = '1234567890123456789';

describe('media/domain/startState', () => {
  it('formatMusicName 超过 18 字符时截断到 16 字符并加省略号', () => {
    assert.equal(formatMusicName(''), '');
    assert.equal(formatMusicName(null), '');
    assert.equal(formatMusicName('123456789012345678'), '123456789012345678');
    assert.equal(formatMusicName(longName), '1234567890123456…');
  });

  it('deriveStartState 覆盖初始化、处理中与照片为空状态', () => {
    const notReady = deriveStartState(input({ mediaReady: false, photoCount: 0 }), limits);
    assert.equal(notReady.disabled, true);
    assert.equal(notReady.hint, '正在读取本地照片与音乐…');
    assert.equal(notReady.warn, false);
    assert.equal(notReady.addDisabled, false);
    assert.equal(notReady.clearDisabled, true);
    assert.equal(notReady.uploadDisabled, false);
    assert.equal(notReady.resetDisabled, true);
    assert.equal(notReady.introMediaStatus, '照片 0/20 · 音乐：内置');
    assert.equal(notReady.photoCountText, '0/20');

    const processingPhotos = deriveStartState(input({ photoBusy: true }), limits);
    assert.equal(processingPhotos.disabled, true);
    assert.equal(processingPhotos.hint, '正在处理照片，请稍候…');
    assert.equal(processingPhotos.addDisabled, true);
    assert.equal(processingPhotos.clearDisabled, true);

    const processingMusic = deriveStartState(input({ musicBusy: true }), limits);
    assert.equal(processingMusic.disabled, true);
    assert.equal(processingMusic.hint, '正在校验音乐文件，请稍候…');
    assert.equal(processingMusic.uploadDisabled, true);
    assert.equal(processingMusic.resetDisabled, true);
    assert.equal(processingMusic.clearDisabled, false);

    const noPhotos = deriveStartState(input({ photoCount: 0 }), limits);
    assert.equal(noPhotos.disabled, true);
    assert.equal(noPhotos.warn, true);
    assert.equal(noPhotos.hint, '请先上传至少 1 张照片（点下方“照片与音乐设置”）');
    assert.equal(noPhotos.clearDisabled, true);
  });

  it('deriveStartState 根据待启用 BGM / beats.json 展示不同提示', () => {
    const pendingBgm = deriveStartState(input({ pendingBgm: { name: 'a' } }), limits);
    assert.equal(pendingBgm.disabled, true);
    assert.equal(pendingBgm.warn, true);
    assert.equal(pendingBgm.hint, 'BGM 尚未启用成功，请在“照片与音乐设置”中重试或恢复内置');
    assert.equal(pendingBgm.resetDisabled, false);

    const pendingBeats = deriveStartState(input({ pendingBeats: { name: 'b.json' } }), limits);
    assert.equal(pendingBeats.disabled, true);
    assert.equal(pendingBeats.hint, '已选择 beats.json，请再上传对应的 BGM 后才能开始');
    assert.equal(pendingBeats.resetDisabled, false);

    const both = deriveStartState(input({ pendingBgm: { name: 'a' }, pendingBeats: { name: 'b.json' } }), limits);
    assert.equal(both.disabled, true);
    assert.equal(both.hint, '自定义音乐尚未启用成功，请在“照片与音乐设置”中重试或恢复内置');
    assert.equal(both.resetDisabled, false);
  });

  it('deriveStartState 就绪状态与自定义音乐名称展示', () => {
    const ready = deriveStartState(input({ photoCount: 3 }), limits);
    assert.equal(ready.disabled, false);
    assert.equal(ready.warn, false);
    assert.equal(ready.hint, '建议开启声音 · 自动适配横竖屏');
    assert.equal(ready.introMediaStatus, '照片 3/20 · 音乐：内置');
    assert.equal(ready.photoCountText, '3/20');
    assert.equal(ready.resetDisabled, true);

    const custom = deriveStartState(
      input({ photoCount: 2, customMusic: { bgmName: longName } }),
      { maxPhotos: 5 },
    );
    assert.equal(custom.disabled, false);
    assert.equal(custom.introMediaStatus, '照片 2/5 · 音乐：自定义（1234567890123456…）');
    assert.equal(custom.photoCountText, '2/5');
    assert.equal(custom.resetDisabled, false);
  });

  it('evaluateShowReadiness 处理处理中、无照片与待启用音乐', () => {
    assert.deepEqual(evaluateShowReadiness(input({ mediaReady: false })), {
      ok: false,
      code: 'processing',
      toast: '本地照片或音乐还在处理中，请稍候',
      ms: 3200,
    });
    assert.deepEqual(evaluateShowReadiness(input({ photoBusy: true })), {
      ok: false,
      code: 'processing',
      toast: '本地照片或音乐还在处理中，请稍候',
      ms: 3200,
    });
    assert.deepEqual(evaluateShowReadiness(input({ musicBusy: true })), {
      ok: false,
      code: 'processing',
      toast: '本地照片或音乐还在处理中，请稍候',
      ms: 3200,
    });

    assert.deepEqual(evaluateShowReadiness(input({ photoCount: 0 })), {
      ok: false,
      code: 'no-photos',
      toast: '请先上传至少 1 张照片',
      ms: 3600,
      goIntro: false,
    });
    const noPhotosReplay = evaluateShowReadiness(input({ photoCount: 0 }), { returnToIntro: true });
    assert.equal(noPhotosReplay.goIntro, true);

    assert.deepEqual(evaluateShowReadiness(input({ pendingBeats: { name: 'b.json' } })), {
      ok: false,
      code: 'pending',
      toast: '请先补传对应的 BGM，或恢复内置音乐',
      ms: 4600,
      goIntro: false,
      openMedia: true,
    });
    assert.deepEqual(evaluateShowReadiness(input({ pendingBgm: { name: 'a' } }), { returnToIntro: true }), {
      ok: false,
      code: 'pending',
      toast: '自定义音乐尚未启用成功，请重新上传或恢复内置音乐',
      ms: 4600,
      goIntro: true,
      openMedia: true,
    });
    assert.deepEqual(evaluateShowReadiness(input({ pendingBgm: {}, pendingBeats: {} })), {
      ok: false,
      code: 'pending',
      toast: '自定义音乐尚未启用成功，请重新上传或恢复内置音乐',
      ms: 4600,
      goIntro: false,
      openMedia: true,
    });
    assert.deepEqual(evaluateShowReadiness(input()), { ok: true });
  });
});
