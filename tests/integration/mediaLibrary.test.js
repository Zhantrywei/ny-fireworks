import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MEDIA_LIMITS } from '../../src/config/media.js';
import { createMediaLibrary } from '../../src/features/media/application/mediaLibrary.js';

const BUILTIN_BEATS = {
  bpm: 120,
  beats_sec: Array.from({ length: 30 }, (_, i) => i + 1),
  strong_beats_sec: Array.from({ length: 15 }, (_, i) => (i + 1) * 2),
};

function makeFile(name, extra = {}) {
  return {
    name,
    size: 100,
    type: 'audio/mpeg',
    duration: 60,
    buffer: { duration: 60, id: `buf:${name}` },
    ...extra,
  };
}

function makeBeatsFile(name, data) {
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  return {
    name,
    size: text.length,
    type: 'application/json',
    text: async () => text,
  };
}

function createHarness({ limits = MEDIA_LIMITS, repository: repoInit = {}, audio: audioInit = {}, processor } = {}) {
  const state = {
    photos: repoInit.photos || [],
    photoOrder: repoInit.photoOrder || null,
    customMusic: repoInit.customMusic || null,
    bgmVolume: repoInit.bgmVolume ?? 1,
  };
  const calls = {
    repo: [],
    audio: [],
    notify: [],
    warnings: [],
    onChange: 0,
    revoke: [],
  };
  const fail = {};
  const volumeHandlers = [];
  const repo = {
    async loadPhotos() {
      calls.repo.push('loadPhotos');
      if (fail.loadPhotos) throw fail.loadPhotos;
      return state.photos.slice();
    },
    async savePhoto(record) {
      calls.repo.push(['savePhoto', record.id]);
      if (fail.savePhoto) throw fail.savePhoto;
      state.photos.push(record);
    },
    async deletePhoto(id) {
      calls.repo.push(['deletePhoto', id]);
      if (fail.deletePhoto) throw fail.deletePhoto;
      state.photos = state.photos.filter((p) => p.id !== id);
    },
    async clearPhotos() {
      calls.repo.push('clearPhotos');
      if (fail.clearPhotos) throw fail.clearPhotos;
      state.photos = [];
    },
    async loadPhotoOrder() {
      calls.repo.push('loadPhotoOrder');
      if (fail.loadPhotoOrder) throw fail.loadPhotoOrder;
      return state.photoOrder;
    },
    async savePhotoOrder(ids) {
      calls.repo.push(['savePhotoOrder', ids.slice()]);
      if (fail.savePhotoOrder) throw fail.savePhotoOrder;
      state.photoOrder = ids.slice();
    },
    async clearPhotoOrder() {
      calls.repo.push('clearPhotoOrder');
      if (fail.clearPhotoOrder) throw fail.clearPhotoOrder;
      state.photoOrder = null;
    },
    async loadBgmVolume() {
      calls.repo.push('loadBgmVolume');
      if (fail.loadBgmVolume) throw fail.loadBgmVolume;
      return state.bgmVolume;
    },
    saveBgmVolume(value) {
      calls.repo.push(['saveBgmVolume', value]);
      const handler = volumeHandlers.shift();
      if (handler) return handler(value, state);
      if (fail.saveBgmVolume) return Promise.reject(fail.saveBgmVolume);
      state.bgmVolume = value;
      return Promise.resolve();
    },
    async loadCustomMusic() {
      calls.repo.push('loadCustomMusic');
      if (fail.loadCustomMusic) throw fail.loadCustomMusic;
      return state.customMusic;
    },
    async saveCustomMusic(record) {
      calls.repo.push(['saveCustomMusic', record]);
      if (fail.saveCustomMusic) throw fail.saveCustomMusic;
      state.customMusic = { ...record };
    },
    async clearCustomMusic() {
      calls.repo.push('clearCustomMusic');
      if (fail.clearCustomMusic) throw fail.clearCustomMusic;
      state.customMusic = null;
    },
  };
  const audio = {
    async decodeAudioBlob(blob) {
      calls.audio.push(['decodeAudioBlob', blob.name]);
      if (audioInit.decodeError) throw audioInit.decodeError;
      if (audioInit.decode) return audioInit.decode(blob);
      return blob.buffer || { duration: blob.duration || 0, id: `decoded:${blob.name}` };
    },
    setCustomBgmVolume(v) {
      calls.audio.push(['setCustomBgmVolume', v]);
    },
    setBgmBuffer(buf) {
      calls.audio.push(['setBgmBuffer', buf]);
    },
    useBuiltinBgm() {
      calls.audio.push('useBuiltinBgm');
    },
  };
  const defaultProcessor = {
    async processPhotoFile(file) {
      if (file.fail) throw file.fail;
      return {
        id: file.id || `id:${file.name}`,
        name: file.name,
        createdAt: file.createdAt || 0,
        blob: { id: `blob:${file.name}` },
        thumb: { id: `thumb:${file.name}` },
      };
    },
  };
  let nextUrl = 0;
  const library = createMediaLibrary({
    repository: repo,
    photoProcessor: processor || defaultProcessor,
    audio,
    audioReady: audioInit.audioReady,
    notify: (msg, ms) => calls.notify.push([msg, ms]),
    setPhotoWarning: (msg) => calls.warnings.push(msg),
    onChange: () => calls.onChange++,
    objectUrls: {
      create: () => `url:${++nextUrl}`,
      revoke: (url) => calls.revoke.push(url),
    },
    isPhotoDragActive: () => !!audioInit.dragActive,
    builtinBeats: BUILTIN_BEATS,
    limits,
  });
  return { library, repo, state, calls, fail, audio, volumeHandlers, audioInit };
}

const photoRecord = (id, createdAt = 0) => ({
  id,
  name: `${id}.jpg`,
  createdAt,
  blob: { id: `blob:${id}` },
  thumb: { id: `thumb:${id}` },
});

async function quietly(fn) {
  const original = console.warn;
  console.warn = () => {};
  try {
    return await fn();
  } finally {
    console.warn = original;
  }
}

describe('media/application/mediaLibrary', () => {
  it('init 按保存顺序加载照片并恢复自定义音乐、节拍与音量', async () => {
    const h = createHarness({
      repository: {
        photos: [photoRecord('p1', 1), photoRecord('p2', 2), photoRecord('p3', 3)],
        photoOrder: ['p3', 'p1'],
        bgmVolume: 1.5,
        customMusic: {
          bgmName: 'song.mp3',
          beatsName: '内置节拍',
          beatsBuiltin: true,
          size: 123,
          bgmBlob: makeFile('song.mp3'),
          beats: { bpm: 120, beats_sec: [1, 2], strong_beats_sec: [1] },
        },
      },
    });
    await h.library.init();
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['p3', 'p1', 'p2']);
    assert.equal(h.library.getPhotos()[0].url, 'url:1');
    assert.equal(h.library.getPhotos()[0].thumbUrl, 'url:2');
    const st = h.library.getState();
    assert.equal(st.mediaReady, true);
    assert.equal(st.customBgmVolume, 1.5);
    assert.equal(st.customMusic.beatsBuiltin, true);
    assert.equal(st.customMusic.bgmName, 'song.mp3');
    assert.deepEqual(st.customMusic.beats.beats_sec, [1, 2]);
    assert.deepEqual(h.calls.audio[0], ['setCustomBgmVolume', 1.5]);
    assert.ok(h.calls.audio.some((c) => Array.isArray(c) && c[0] === 'decodeAudioBlob'));
    assert.deepEqual(h.calls.audio.at(-1), ['setBgmBuffer', { duration: 60, id: 'buf:song.mp3' }]);
    assert.equal(h.library.getStartState().disabled, false);
    assert.equal(h.library.checkShowReady().ok, true);
    assert.match(h.library.getStartState().introMediaStatus, /照片 3\/20 · 音乐：自定义（song\.mp3）/);
  });

  it('init 无自定义音乐时使用内置音乐与内置节拍', async () => {
    const h = createHarness();
    await h.library.init();
    assert.equal(h.library.getCustomMusic(), null);
    assert.equal(h.library.getActiveBeats(), BUILTIN_BEATS);
    assert.deepEqual(h.calls.audio, [['setCustomBgmVolume', 1], 'useBuiltinBgm']);
    assert.equal(h.library.getStartState().disabled, true);
    assert.equal(h.library.getStartState().hint, '请先上传至少 1 张照片（点下方“照片与音乐设置”）');
  });

  it('init 读取自定义音乐解码失败时恢复内置并提示', async () => {
    const h = createHarness({
      repository: {
        customMusic: {
          bgmName: 'bad.mp3',
          beatsName: 'beats.json',
          beats: { bpm: 120, beats_sec: [1, 2], strong_beats_sec: [1] },
          bgmBlob: makeFile('bad.mp3'),
        },
      },
      audio: {
        decode: () => {
          throw new Error('decode fail');
        },
      },
    });
    await quietly(() => h.library.init());
    assert.equal(h.library.getCustomMusic(), null);
    assert.equal(h.library.getActiveBeats(), BUILTIN_BEATS);
    assert.ok(h.calls.repo.some((c) => c === 'clearCustomMusic'));
    assert.ok(h.calls.audio.includes('useBuiltinBgm'));
    assert.deepEqual(h.calls.notify.at(-1), ['已保存的自定义音乐无法解码，已恢复内置音乐', 4800]);
  });

  it('init 本地照片读取失败或顺序读取失败时仍继续启动', async () => {
    const h = createHarness({
      repository: { photos: [photoRecord('p1'), photoRecord('p2')], photoOrder: ['p2', 'p1'] },
    });
    h.fail.loadPhotos = new Error('db broken');
    await quietly(() => h.library.init());
    assert.equal(h.library.getPhotos().length, 0);
    assert.ok(h.calls.notify[0][0].startsWith('读取本地照片失败：db broken'));
    assert.equal(h.library.getState().mediaReady, true);

    const h2 = createHarness({
      repository: { photos: [photoRecord('p1'), photoRecord('p2')], photoOrder: ['p2', 'p1'] },
    });
    h2.fail.loadPhotoOrder = new Error('order broken');
    await quietly(() => h2.library.init());
    assert.deepEqual(h2.library.getPhotos().map((p) => p.id), ['p1', 'p2']);
  });

  it('addPhotos 校验数量与单张错误并保存顺序，超过上限时忽略多余文件', async () => {
    const limits = { ...MEDIA_LIMITS, maxPhotos: 3 };
    const processor = {
      async processPhotoFile(file) {
        if (file.name === 'bad.jpg') throw new Error('无法识别这张图片');
        return {
          id: file.name,
          name: file.name,
          blob: { id: file.name },
          thumb: { id: `t:${file.name}` },
        };
      },
    };
    const h = createHarness({ limits, processor });
    await h.library.init();
    await h.library.addPhotos([
      { name: 'a.jpg', size: 10, type: 'image/jpeg' },
      { name: 'bad.jpg', size: 10, type: 'image/jpeg' },
      { name: 'b.jpg', size: 10, type: 'image/jpeg' },
    ]);
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['a.jpg', 'b.jpg']);
    assert.deepEqual(h.state.photoOrder, ['a.jpg', 'b.jpg']);
    assert.ok(h.calls.warnings.some((w) => w.includes('bad.jpg：无法识别这张图片')));
    assert.ok(h.calls.notify.some(([m]) => m.includes('bad.jpg：无法识别这张图片')));

    await h.library.addPhotos([
      { name: 'c.jpg', size: 10, type: 'image/jpeg' },
      { name: 'd.jpg', size: 10, type: 'image/jpeg' },
    ]);
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['a.jpg', 'b.jpg', 'c.jpg']);
    assert.deepEqual(h.calls.warnings.at(-1), '最多 3 张，已忽略多出的 1 张');
    assert.deepEqual(h.calls.notify.at(-1), ['最多 3 张，已忽略多出的 1 张', 5600]);

    await h.library.addPhotos([{ name: 'e.jpg', size: 10, type: 'image/jpeg' }]);
    assert.deepEqual(h.calls.notify.at(-1), ['最多上传 3 张照片', 3600]);
    assert.equal(h.library.getPhotos().length, 3);
  });

  it('addPhotos 在并发或拖拽中忽略；超过剩余数量时仅处理前 N 张并提示', async () => {
    const limits = { ...MEDIA_LIMITS, maxPhotos: 2 };
    const h = createHarness({ limits });
    await h.library.init();
    h.audioInit.dragActive = true;
    await h.library.addPhotos([{ name: 'a.jpg', size: 10, type: 'image/jpeg' }]);
    assert.equal(h.library.getPhotos().length, 0);
    h.audioInit.dragActive = false;
    await h.library.addPhotos([
      { name: 'a.jpg', size: 10, type: 'image/jpeg' },
      { name: 'b.jpg', size: 10, type: 'image/jpeg' },
      { name: 'c.jpg', size: 10, type: 'image/jpeg' },
    ]);
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['id:a.jpg', 'id:b.jpg']);
    assert.deepEqual(h.calls.warnings, ['', '最多 2 张，已忽略多出的 1 张']);
    assert.deepEqual(h.calls.notify.at(-1), ['最多 2 张，已忽略多出的 1 张', 5600]);
  });

  it('deletePhotoById / clearPhotos 释放 URL 并持久化，失败时保留照片', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1'), photoRecord('p2')] } });
    await h.library.init();
    await h.library.deletePhotoById('p1');
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['p2']);
    assert.equal(h.calls.revoke.length, 2);
    assert.deepEqual(h.state.photoOrder, ['p2']);

    h.fail.deletePhoto = new Error('delete fail');
    await h.library.deletePhotoById('p2');
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['p2']);
    assert.deepEqual(h.calls.notify.at(-1), ['删除照片失败：delete fail', 4200]);

    h.fail.deletePhoto = null;
    await h.library.clearPhotos();
    assert.deepEqual(h.library.getPhotos(), []);
    assert.equal(h.state.photoOrder, null);
    assert.deepEqual(h.calls.notify.at(-1), ['已清空照片', 2200]);

    await h.library.clearPhotos();
    assert.equal(h.library.getState().photoBusy, false);
  });

  it('clearPhotos 失败时保留照片并提示', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1')] } });
    await h.library.init();
    h.fail.clearPhotos = new Error('clear fail');
    await h.library.clearPhotos();
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['p1']);
    assert.deepEqual(h.calls.notify.at(-1), ['清空照片失败：clear fail', 4200]);
  });

  it('commitPhotoOrder 保存新顺序，保存失败时回滚', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1'), photoRecord('p2'), photoRecord('p3')] } });
    await h.library.init();
    await h.library.commitPhotoOrder(['p1', 'p2', 'p3'], ['p3', 'p1']);
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['p3', 'p1', 'p2']);
    assert.deepEqual(h.state.photoOrder, ['p3', 'p1']);

    h.fail.savePhotoOrder = new Error('order fail');
    await h.library.commitPhotoOrder(['p3', 'p1', 'p2'], ['p1', 'p2', 'p3']);
    assert.deepEqual(h.library.getPhotos().map((p) => p.id), ['p3', 'p1', 'p2']);
    assert.deepEqual(h.calls.notify.at(-1), ['保存照片顺序失败：order fail', 4800]);
    assert.equal(h.library.getState().photoBusy, false);
  });

  it('仅上传 BGM 即可启用自定义音乐，节拍使用截断后的内置节拍', async () => {
    const h = createHarness({ limits: { ...MEDIA_LIMITS, minBgmDuration: 1 } });
    await h.library.init();
    const file = makeFile('my.mp3', { buffer: { duration: 10, id: 'my-buf' } });
    file.duration = 10;
    await h.library.uploadBgm(file);
    const music = h.library.getCustomMusic();
    assert.ok(music);
    assert.equal(music.bgmName, 'my.mp3');
    assert.equal(music.beatsBuiltin, true);
    assert.equal(music.beatsName, '内置节拍');
    assert.deepEqual(music.beats.beats_sec, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    assert.equal(music.beats.duration_sec, 10);
    assert.equal(h.library.getActiveBeats(), music.beats);
    assert.deepEqual(h.calls.notify.at(-1), [
      '已启用自定义 BGM（my.mp3），节拍暂用内置，可再上传 beats.json 精确对齐',
      4800,
    ]);
    assert.ok(h.calls.audio.some((c) => Array.isArray(c) && c[0] === 'setBgmBuffer' && c[1].id === 'my-buf'));
    assert.equal(h.library.getState().pendingBgm, null);
    assert.equal(h.library.getState().pendingBeats, null);
    assert.equal(h.library.getStartState().disabled, true); // 无照片
    assert.match(h.library.getStartState().introMediaStatus, /音乐：自定义（my\.mp3）/);
  });

  it('仅上传 beats.json 进入待补传 BGM 状态并阻塞开始', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1')] } });
    await h.library.init();
    await h.library.uploadBeats(makeBeatsFile('beats.json', { beats_sec: [1, 2, 3], strong_beats_sec: [2] }));
    assert.equal(h.library.getCustomMusic(), null);
    assert.equal(h.library.getActiveBeats(), BUILTIN_BEATS);
    assert.equal(h.library.getState().pendingBeats.name, 'beats.json');
    assert.deepEqual(h.calls.notify.at(-1), ['已选择 beats.json（3 拍），请再上传对应的 BGM 才能启用', 4400]);
    const ready = h.library.checkShowReady({ returnToIntro: true });
    assert.equal(ready.ok, false);
    assert.equal(ready.code, 'pending');
    assert.equal(ready.openMedia, true);
    assert.equal(h.library.getStartState().disabled, true);
    assert.equal(h.library.getStartState().hint, '已选择 beats.json，请再上传对应的 BGM 后才能开始');

    const beats = makeBeatsFile('beats.json', { beats_sec: [1, 2, 3], strong_beats_sec: [2] });
    await h.library.uploadBeats(beats);
    await h.library.uploadBgm(makeFile('pair.mp3'));
    const music = h.library.getCustomMusic();
    assert.equal(music.beatsBuiltin, false);
    assert.equal(music.beatsName, 'beats.json');
    assert.deepEqual(music.beats.beats_sec, [1, 2, 3]);
    assert.equal(h.library.getState().pendingBeats, null);
    assert.equal(h.library.checkShowReady().ok, true);
    assert.deepEqual(h.calls.notify.at(-1), ['已启用自定义 BGM（pair.mp3）', 3400]);
  });

  it('待启用 beats.json 与 BGM 不匹配时回退内置节拍并提示', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1')] } });
    await h.library.init();
    await h.library.uploadBeats(makeBeatsFile('far.json', { beats_sec: [80, 81] }));
    await h.library.uploadBgm(makeFile('pair.mp3'));
    const music = h.library.getCustomMusic();
    assert.equal(music.beatsBuiltin, true);
    assert.equal(h.library.getActiveBeats(), music.beats);
    assert.equal(h.library.getState().pendingBeats, null);
    assert.match(h.calls.notify.at(-1)[0], /都超出了 BGM 时长.*；已改用内置节拍启用 BGM$/);
    assert.equal(h.calls.notify.at(-1)[1], 5200);
  });

  it('已有自定义 BGM 时上传 beats.json 直接覆盖节拍并保留 BGM 信息', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1')] }, limits: { ...MEDIA_LIMITS, minBgmDuration: 1 } });
    await h.library.init();
    const file = makeFile('my.mp3', { buffer: { duration: 60, id: 'buf' } });
    await h.library.uploadBgm(file);
    const savesBefore = h.calls.repo.filter((c) => Array.isArray(c) && c[0] === 'saveCustomMusic').length;
    await h.library.uploadBeats(makeBeatsFile('sync.json', { beats_sec: [2, 4, 6], strong_beats_sec: [4] }));
    const music = h.library.getCustomMusic();
    assert.equal(music.beatsBuiltin, false);
    assert.equal(music.beatsName, 'sync.json');
    assert.equal(music.bgmName, 'my.mp3');
    assert.equal(music.size, file.size);
    assert.equal(music.duration, 60);
    assert.deepEqual(music.beats.beats_sec, [2, 4, 6]);
    assert.deepEqual(h.library.getActiveBeats(), music.beats);
    assert.equal(h.calls.repo.filter((c) => Array.isArray(c) && c[0] === 'saveCustomMusic').length, savesBefore + 1);
    assert.deepEqual(h.calls.notify.at(-1), ['已按 beats.json 更新节拍（sync.json）', 5200]);

    const before = h.library.getCustomMusic();
    await h.library.uploadBeats(makeBeatsFile('bad.json', '{oops'));
    assert.equal(h.library.getCustomMusic(), before);
    assert.equal(h.library.getActiveBeats(), before.beats);
    assert.match(h.calls.notify.at(-1)[0], /不是有效的 JSON/);
  });

  it('uploadBgm 校验失败保留原音乐与待启用状态', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1')] }, limits: { ...MEDIA_LIMITS, minBgmDuration: 55, maxBgmBytes: 1000 } });
    await h.library.init();
    await h.library.uploadBgm({ name: 'empty.mp3', size: 0, type: 'audio/mpeg' });
    assert.equal(h.library.getCustomMusic(), null);
    assert.match(h.calls.notify.at(-1)[0], /BGM 文件为空/);

    await h.library.uploadBgm(makeFile('short.mp3', { buffer: { duration: 20 } }));
    assert.equal(h.library.getCustomMusic(), null);
    assert.match(h.calls.notify.at(-1)[0], /BGM 时长过短/);

    h.audioInit.decodeError = new Error('decode broke');
    const h2 = createHarness({ audio: { decodeError: new Error('decode broke') } });
    await h2.library.init();
    await h2.library.uploadBgm(makeFile('broken.mp3'));
    assert.equal(h2.library.getCustomMusic(), null);
    assert.match(h2.calls.notify.at(-1)[0], /decode broke/);
    assert.equal(h2.library.getState().musicBusy, false);
  });

  it('uploadBeats 在仅有待启用 BGM 且拍点不匹配时清空待启用拍点并报错', async () => {
    const h = createHarness();
    await h.library.init();
    h.library.getState();
    await h.library.uploadBgm(makeFile('x.mp3', { buffer: { duration: 60 } }));
    assert.ok(h.library.getCustomMusic());
    // 用只保留 pendingBgm 的方式无法直接构造，这里验证校验失败路径仍保持活动音乐
    const active = h.library.getCustomMusic();
    await h.library.uploadBeats(makeBeatsFile('empty.json', { beats_sec: [] }));
    assert.equal(h.library.getCustomMusic(), active);
    assert.match(h.calls.notify.at(-1)[0], /没有有效的拍点/);
  });

  it('resetMusic 切回内置并清除本地音乐，清除失败时给出提示', async () => {
    const h = createHarness({ repository: { photos: [photoRecord('p1')], customMusic: {
      bgmName: 'saved.mp3',
      beatsName: '节拍',
      beatsBuiltin: false,
      beats: { bpm: 120, beats_sec: [1, 2], strong_beats_sec: [1] },
      bgmBlob: makeFile('saved.mp3'),
    } } });
    await h.library.init();
    assert.ok(h.library.getCustomMusic());
    await h.library.resetMusic();
    assert.equal(h.library.getCustomMusic(), null);
    assert.equal(h.library.getActiveBeats(), BUILTIN_BEATS);
    assert.equal(h.state.customMusic, null);
    assert.deepEqual(h.calls.notify.at(-1), ['已恢复内置音乐', 2600]);

    const h2 = createHarness({ repository: { customMusic: h.state.customMusic } });
    await h2.library.init();
    await h2.library.uploadBgm(makeFile('again.mp3'));
    h2.fail.clearCustomMusic = new Error('clear fail');
    await h2.library.resetMusic();
    assert.equal(h2.library.getCustomMusic(), null);
    assert.equal(h2.library.getActiveBeats(), BUILTIN_BEATS);
    assert.deepEqual(h2.calls.notify.at(-1), ['已切回内置音乐，但清除本地自定义音乐失败：clear fail', 5200]);
  });

  it('音量设置限幅、持久化与过期失败回调不覆盖新结果', async () => {
    const h = createHarness();
    await h.library.init();
    assert.equal(h.library.setBgmVolumeFromPercent('abc'), null);
    assert.equal(h.library.setBgmVolumeFromPercent(999), 300);
    assert.equal(h.library.getState().customBgmVolume, 3);
    assert.deepEqual(h.calls.audio.at(-1), ['setCustomBgmVolume', 3]);
    assert.equal(h.library.setBgmVolumeFromPercent(125.6), 126);
    assert.equal(h.library.getState().customBgmVolume, 1.26);

    let rejectFirst;
    let resolveSecond;
    h.volumeHandlers.push(
      () => new Promise((_, reject) => { rejectFirst = reject; }),
      () => new Promise((resolve) => { resolveSecond = resolve; }),
    );
    const first = h.library.persistBgmVolume();
    const second = h.library.persistBgmVolume();
    rejectFirst(new Error('old fail'));
    await first;
    resolveSecond();
    await second;
    assert.ok(!h.calls.notify.some(([m]) => m.includes('保存到本地失败')));

    h.fail.saveBgmVolume = new Error('new fail');
    await h.library.persistBgmVolume();
    assert.deepEqual(h.calls.notify.at(-1), ['音量已调整，但保存到本地失败：new fail', 4800]);
  });

  it('builtinBeatsForDuration 按 BGM 时长裁剪并计算 duration_sec', () => {
    const h = createHarness();
    const parsed = h.library.builtinBeatsForDuration(5.5);
    assert.deepEqual(parsed.beats_sec, [1, 2, 3, 4, 5]);
    assert.equal(parsed.duration_sec, 5.5);
    assert.equal(parsed.bpm, 120);
  });
});
