import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RECORD_PROFILES } from '../../src/config/recording.js';
import { createRecordingController } from '../../src/features/recording/application/recordingController.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup(options = {}) {
  const calls = [];
  const tracks = [];
  const toasts = [];
  const classSet = new Set();
  let now = 1000;
  let showRunning = false;
  let showStarts = 0;
  let abortCount = 0;
  let begins = 0;
  let frameCount = 0;
  let fullscreenCount = 0;
  let exitCount = 0;

  const doc = {
    visibilityState: 'visible',
    fullscreenElement: null,
    documentElement: {
      classList: {
        add: (c) => classSet.add(c),
        remove: (c) => classSet.delete(c),
        contains: (c) => classSet.has(c),
      },
      requestFullscreen: () => {
        fullscreenCount++;
        calls.push('requestFullscreen');
        if (options.requestFullscreen) return options.requestFullscreen(doc);
        doc.fullscreenElement = doc.documentElement;
        return Promise.resolve();
      },
    },
    exitFullscreen: () => {
      exitCount++;
      calls.push('exitFullscreen');
      doc.fullscreenElement = null;
      return Promise.resolve();
    },
  };

  let layoutKey = options.layoutKey || 'landscape';
  const box = options.box || { w: 1280, h: 720 };
  const photoCards = ['card0', 'card1'];
  const stage = {
    layout: { photo: { marker: 'photo-layout' } },
    stageBox: { w: box.w, h: box.h },
    renderer: { domElement: { tag: 'webgl-canvas' } },
    get layoutKey() {
      return layoutKey;
    },
    set layoutKey(v) {
      layoutKey = v;
    },
    applyLayout(key) {
      layoutKey = key;
      calls.push(['applyLayout', key]);
    },
    applyRecordingStage(profile) {
      calls.push(['applyRecordingStage', profile]);
    },
    restoreAfterRecording(running) {
      calls.push(['restoreAfterRecording', running]);
    },
    layoutStageBox() {
      calls.push('layoutStageBox');
      return { ...box };
    },
  };

  let audioMixReleased = 0;
  const audioMix = {
    stream: { marker: 'audio-stream' },
    release() {
      audioMixReleased++;
      calls.push('audioMix.release');
    },
  };
  let sfxMuted = false;
  let sfxMutedCalls = [];
  const audio = {
    setSfxMuted(v) {
      sfxMuted = v;
      sfxMutedCalls.push(v);
      calls.push(['setSfxMuted', v]);
    },
    stopBgm() {
      calls.push('stopBgm');
    },
    stopCrowd() {
      calls.push('stopCrowd');
    },
    async unlock() {
      calls.push('unlock');
    },
    createRecordingStream() {
      calls.push('createRecordingStream');
      return audioMix;
    },
  };

  const show = {
    isRunning: () => showRunning,
    setRunning: (v) => {
      showRunning = v;
    },
    startShow: () => {
      showRunning = true;
      showStarts++;
      calls.push('show.startShow');
    },
    abortToReplay: () => {
      showRunning = false;
      abortCount++;
      calls.push('show.abortToReplay');
    },
    getPhotoCards: () => photoCards,
  };

  const dialog = {
    selection: options.selection || { orientation: 'landscape', quality: 'hd' },
    openResult: options.openResult ?? true,
    busyCalls: [],
    openCalls: [],
    syncLayoutCalls: [],
    closeCalls: 0,
    forceCloseCalls: 0,
    open(args) {
      this.openCalls.push(args);
      calls.push(['dialog.open', args]);
      return this.openResult;
    },
    getSelection() {
      calls.push('dialog.getSelection');
      return { ...this.selection };
    },
    setBusy(b) {
      this.busyCalls.push(b);
      calls.push(['dialog.setBusy', b]);
    },
    close() {
      this.closeCalls++;
      calls.push('dialog.close');
    },
    forceClose() {
      this.forceCloseCalls++;
      calls.push('dialog.forceClose');
    },
    syncLayout(key) {
      this.syncLayoutCalls.push(key);
      calls.push(['dialog.syncLayout', key]);
    },
  };

  const video = options.video || {
    currentTime: 0,
    ended: false,
    play() {
      calls.push('hint.play');
      if (options.playReject) return Promise.reject(new Error('autoplay blocked'));
      return Promise.resolve();
    },
  };
  const rotateHint = {
    prepareCalls: 0,
    clearCalls: 0,
    previews: [],
    async prepare() {
      this.prepareCalls++;
      calls.push('rotateHint.prepare');
      if (options.prepareThrows) throw new Error('video load failed');
      return options.hintReady ?? false;
    },
    duration() {
      calls.push('rotateHint.duration');
      return options.hintDuration ?? 3.07;
    },
    getVideo() {
      calls.push('rotateHint.getVideo');
      return video;
    },
    setPreview(alpha) {
      this.previews.push(alpha);
      calls.push(['rotateHint.setPreview', alpha]);
    },
    clear() {
      this.clearCalls++;
      calls.push('rotateHint.clear');
    },
  };

  let recorderRef = null;
  const canvasRecorderFactory = (handlers) => {
    const rec = {
      handlers,
      active: false,
      start(canvas, audioMixArg, prof) {
        calls.push(['recorder.start', canvas, audioMixArg, prof]);
        if (options.startOk === false) return false;
        rec.active = true;
        return true;
      },
      stop() {
        if (!rec.active) return;
        rec.active = false;
        calls.push('recorder.stop');
        handlers.onEnd();
      },
      cancel() {
        if (!rec.active) return false;
        rec.active = false;
        calls.push('recorder.cancel');
        handlers.onEnd();
        return true;
      },
    };
    recorderRef = rec;
    return rec;
  };

  const compositors = [];
  class CompositorClass {
    constructor(width, height) {
      this.width = width;
      this.height = height;
      this.canvas = { canvas: 'composite', width, height };
      this.draws = [];
      this.snapshots = 0;
      this.fades = [];
      this.hints = [];
      compositors.push(this);
      calls.push(['compositor.new', width, height]);
    }
    draw(...args) {
      this.draws.push(args);
      calls.push(['compositor.draw', ...args]);
    }
    clearFade() {
      calls.push('compositor.clearFade');
    }
    drawHint(v, alpha) {
      this.hints.push([v, alpha]);
      calls.push(['compositor.drawHint', v, alpha]);
    }
    drawFade(alpha) {
      this.fades.push(alpha);
      calls.push(['compositor.drawFade', alpha]);
    }
    snapshot() {
      this.snapshots++;
      calls.push('compositor.snapshot');
    }
  }

  const recording = createRecordingController({
    stage,
    audio,
    audioReady: options.audioReady || Promise.resolve(),
    toast: { show: (text, ms) => toasts.push([text, ms]) },
    track: (name, payload) => tracks.push([name, payload]),
    show,
    dialog,
    rotateHint,
    beginShow: () => {
      begins++;
      calls.push('beginShow');
    },
    hideIntro: () => calls.push('hideIntro'),
    startBtn: options.startBtn === undefined ? { id: 'startBtn' } : options.startBtn,
    replayBtn: options.replayBtn === undefined ? { id: 'replayBtn' } : options.replayBtn,
    canvasRecorderFactory,
    CompositorClass,
    doc,
    performanceObj: { now: () => now },
    requestFrame: (cb) => {
      frameCount++;
      return options.requestFrame ? options.requestFrame(cb) : cb();
    },
  });

  return {
    recording,
    doc,
    stage,
    audio,
    audioMix,
    show,
    dialog,
    rotateHint,
    video,
    calls,
    tracks,
    toasts,
    classSet,
    compositors,
    get recorder() {
      return recorderRef;
    },
    get now() {
      return now;
    },
    setNow: (v) => {
      now = v;
    },
    get showRunning() {
      return showRunning;
    },
    get showStarts() {
      return showStarts;
    },
    get abortCount() {
      return abortCount;
    },
    get begins() {
      return begins;
    },
    get frameCount() {
      return frameCount;
    },
    get fullscreenCount() {
      return fullscreenCount;
    },
    get exitCount() {
      return exitCount;
    },
    get audioMixReleased() {
      return audioMixReleased;
    },
    get sfxMuted() {
      return sfxMuted;
    },
    get sfxMutedCalls() {
      return sfxMutedCalls;
    },
    photoCards,
  };
}

const callNames = (h) => h.calls.filter((c) => typeof c === 'string');

describe('recording/application/recordingController', () => {
  it('openRecordAsk 记录来源、透传布局与返回焦点，关闭/强制关闭/同步布局委托给弹窗', () => {
    const h = setup();
    assert.equal(h.recording.openRecordAsk('start'), true);
    assert.deepEqual(h.dialog.openCalls[0], { returnFocus: { id: 'startBtn' }, layoutKey: 'landscape' });
    assert.equal(h.recording.openRecordAsk(), true); // 默认 entry=start
    assert.deepEqual(h.tracks, [
      ['record_ask_open', { entry: 'start' }],
      ['record_ask_open', { entry: 'start' }],
    ]);

    assert.equal(h.recording.openRecordAsk('replay'), true);
    assert.deepEqual(h.dialog.openCalls[2], { returnFocus: { id: 'replayBtn' }, layoutKey: 'landscape' });
    assert.deepEqual(h.tracks[2], ['record_ask_open', { entry: 'replay' }]);

    h.dialog.openResult = false;
    assert.equal(h.recording.openRecordAsk('start'), false);
    assert.equal(h.tracks.length, 3);

    h.recording.closeRecordAsk();
    h.recording.forceCloseAsk();
    h.recording.syncLayout('portrait');
    assert.equal(h.dialog.closeCalls, 1);
    assert.equal(h.dialog.forceCloseCalls, 1);
    assert.deepEqual(h.dialog.syncLayoutCalls, ['portrait']);

    const h2 = setup({ replayBtn: null });
    h2.recording.openRecordAsk('replay');
    assert.deepEqual(h2.dialog.openCalls[0].returnFocus, { id: 'startBtn' });
    const h3 = setup({ startBtn: null, replayBtn: null });
    h3.recording.openRecordAsk('start');
    assert.equal(h3.dialog.openCalls[0].returnFocus, null);
  });

  it('横屏录制：应用档位、创建合成器与录制流、开始演出，停止后保存记录埋点', async () => {
    const h = setup({ selection: { orientation: 'landscape', quality: 'qhd' } });
    assert.equal(h.recording.isActive(), false);
    assert.equal(h.recording.isPreparing(), false);
    assert.equal(h.recording.isRecording(), false);
    assert.equal(h.recording.canFade(), false);
    assert.equal(h.recording.startFade(() => {}), false);

    await h.recording.confirm();

    assert.deepEqual(h.dialog.busyCalls, [true, false]);
    assert.ok(!h.calls.some((c) => Array.isArray(c) && c[0] === 'applyLayout'));
    assert.ok(h.calls.some((c) => Array.isArray(c) && c[0] === 'applyRecordingStage' && c[1] === RECORD_PROFILES.qhd));
    assert.equal(h.fullscreenCount, 1);
    assert.equal(h.frameCount, 2);
    assert.ok(h.classSet.has('recording'));
    assert.equal(h.compositors.length, 1);
    assert.equal(h.compositors[0].width, 2560);
    assert.equal(h.compositors[0].height, 1440);
    assert.equal(h.compositors[0].canvas.width, 2560);
    const startCall = h.calls.find((c) => Array.isArray(c) && c[0] === 'recorder.start');
    assert.ok(startCall);
    assert.equal(startCall[1], h.compositors[0].canvas);
    assert.equal(startCall[2], h.audioMix);
    assert.equal(startCall[3], RECORD_PROFILES.qhd);
    const createStreamIdx = h.calls.findIndex((c) => c === 'createRecordingStream');
    const startIdx = h.calls.indexOf(startCall);
    assert.ok(createStreamIdx >= 0 && createStreamIdx < startIdx);
    assert.deepEqual(h.tracks, [['record_start', { orientation: 'landscape', quality: 'qhd' }]]);
    assert.equal(h.begins, 1);
    assert.equal(h.rotateHint.prepareCalls, 0);
    assert.equal(h.recording.isActive(), true);
    assert.equal(h.recording.isPreparing(), false);
    assert.equal(h.recording.isRecording(), true);
    assert.equal(h.recording.canFade(), true);
    assert.deepEqual(h.recording.getState().meta, { orientation: 'landscape', quality: 'qhd' });
    assert.equal(h.recording.getState().hintActive, false);

    h.recording.drawFrame(1000);
    const comp = h.compositors[0];
    assert.equal(comp.draws.length, 1);
    assert.deepEqual(comp.draws[0], [
      h.stage.renderer.domElement,
      h.photoCards,
      1280,
      720,
      h.stage.layout.photo,
      false,
    ]);
    h.recording.updateCssBox({ w: 1000, h: 600 });
    h.recording.drawFrame(1050);
    assert.equal(comp.draws[1][2], 1000);
    assert.equal(comp.draws[1][3], 600);

    const busyBefore = h.dialog.busyCalls.length;
    const trackBefore = h.tracks.length;
    const startsBefore = h.calls.filter((c) => Array.isArray(c) && c[0] === 'recorder.start').length;
    await h.recording.confirm();
    assert.equal(h.dialog.busyCalls.length, busyBefore);
    assert.equal(h.tracks.length, trackBefore);
    assert.equal(h.calls.filter((c) => Array.isArray(c) && c[0] === 'recorder.start').length, startsBefore);

    h.recording.stopRecorder();
    assert.equal(h.recorder.active, false);
    assert.equal(h.recording.isActive(), false);
    assert.equal(h.recording.isRecording(), false);
    assert.equal(h.recording.canFade(), true);
    assert.equal(h.recording.getState().meta, null);
    assert.equal(h.showRunning, false);
    assert.ok(h.calls.some((c) => Array.isArray(c) && c[0] === 'restoreAfterRecording' && c[1] === false));
    assert.equal(h.audioMixReleased, 1);
    assert.equal(h.sfxMuted, false);
    assert.ok(!h.classSet.has('recording'));
    assert.equal(h.exitCount, 1);
    assert.ok(callNames(h).includes('compositor.clearFade'));

    h.recorder.handlers.onSaved('2027跨年烟花秀.mp4');
    assert.deepEqual(h.tracks.at(-1), ['record_saved', { orientation: 'landscape', quality: 'qhd' }]);
    assert.deepEqual(h.toasts.at(-1), ['录屏已保存：2027跨年烟花秀.mp4', 5600]);

    h.recording.stopRecorder();
    assert.equal(h.audioMixReleased, 1);
    assert.equal(h.recording.startFade(() => {}), false);
  });

  it('录制启动失败：记录 start_failed、恢复舞台并直接开始播放', async () => {
    const h = setup({ selection: { orientation: 'landscape', quality: 'hd' }, startOk: false });
    await h.recording.confirm();

    assert.deepEqual(h.tracks, [
      ['record_failed', { orientation: 'landscape', quality: 'hd', reason: 'start_failed' }],
    ]);
    assert.deepEqual(h.toasts, [['未能开启录屏，直接开始播放', 4200]]);
    assert.equal(h.begins, 1);
    assert.equal(h.recording.isActive(), false);
    assert.deepEqual(h.recording.getState().meta, null);
    assert.deepEqual(h.dialog.busyCalls, [true, false]);
    assert.ok(h.calls.some((c) => Array.isArray(c) && c[0] === 'restoreAfterRecording' && c[1] === false));
    assert.equal(h.audioMixReleased, 1);
    assert.ok(!h.classSet.has('recording'));
    assert.equal(h.exitCount, 1);
    assert.ok(h.compositors.length === 1);
    assert.equal(h.compositors[0].width, 1920);
    assert.equal(h.compositors[0].height, 1080);
  });

  it('录制无数据失败：记录 no_data 并提示未录到画面', async () => {
    const h = setup({ selection: { orientation: 'landscape', quality: 'hd' } });
    await h.recording.confirm();
    h.recording.stopRecorder();
    h.recorder.handlers.onFail('未录到画面，视频未保存');
    assert.deepEqual(h.tracks.at(-1), [
      'record_failed',
      { orientation: 'landscape', quality: 'hd', reason: 'no_data' },
    ]);
    assert.deepEqual(h.toasts.at(-1), ['未录到画面，视频未保存', 4800]);
  });

  it('旋转横屏 + 引导视频成功：隐藏原界面、预绘首帧、按阶段叠化并清空引导', async () => {
    const h = setup({
      layoutKey: 'portrait',
      box: { w: 1080, h: 1920 },
      selection: { orientation: 'rotated', quality: 'hd' },
      hintReady: true,
      hintDuration: 3.07,
    });
    await h.recording.confirm();

    assert.ok(h.calls.some((c) => Array.isArray(c) && c[0] === 'applyLayout' && c[1] === 'landscape'));
    assert.equal(h.stage.layoutKey, 'landscape');
    assert.equal(h.rotateHint.prepareCalls, 1);
    assert.deepEqual(h.tracks, [
      ['record_start', { orientation: 'rotated', quality: 'hd', hint_ok: true }],
    ]);
    assert.deepEqual(h.recording.getState().meta, { orientation: 'rotated', quality: 'hd', hint_ok: true });
    assert.equal(h.recording.getState().hintActive, true);
    assert.equal(h.begins, 0);
    assert.ok(callNames(h).includes('hideIntro'));
    assert.equal(h.dialog.forceCloseCalls, 1);
    assert.ok(h.sfxMuted);
    assert.ok(callNames(h).includes('stopBgm'));
    assert.ok(callNames(h).includes('stopCrowd'));
    assert.ok(callNames(h).includes('unlock'));
    assert.ok(callNames(h).includes('hint.play'));
    const comp = h.compositors[0];
    assert.equal(comp.width, 1080);
    assert.equal(comp.height, 1920);
    const hintsBeforeFrame = comp.hints.length;
    assert.ok(hintsBeforeFrame >= 2, '准备阶段与启动后各预绘一次引导首帧');
    assert.ok(comp.hints.every(([v, alpha]) => v === h.video && alpha === 1));
    assert.ok(h.rotateHint.previews.includes(1));
    const unlockIdx = h.calls.indexOf('unlock');
    const preDrawIdx = h.calls.findIndex((c) => Array.isArray(c) && c[0] === 'compositor.drawHint');
    const recStartIdx = h.calls.findIndex((c) => Array.isArray(c) && c[0] === 'recorder.start');
    assert.ok(unlockIdx < preDrawIdx && preDrawIdx < recStartIdx);

    // 1) 引导播放中（未到叠化点）
    h.recording.drawFrame(1000);
    assert.equal(comp.hints.length, hintsBeforeFrame + 1);
    assert.equal(h.showStarts, 0);
    assert.equal(h.begins, 0);
    assert.equal(h.recording.getState().hintActive, true);

    // 2) 进入叠化区间：启动演出并混合引导层
    h.video.currentTime = 2.7;
    h.recording.drawFrame(1100);
    assert.equal(h.showStarts, 1);
    assert.equal(comp.draws.length, 1);
    assert.deepEqual(comp.draws[0], [
      h.stage.renderer.domElement,
      h.photoCards,
      1080,
      1920,
      h.stage.layout.photo,
      true,
    ]);
    const mixHint = comp.hints.at(-1);
    assert.equal(mixHint[0], h.video);
    assert.ok(Math.abs(mixHint[1] - (1 - (2.7 - 2.47) / 0.6)) < 1e-9);
    assert.equal(h.recording.getState().hintActive, true);

    // 3) 引导结束：清空引导，仅绘制演出画面
    h.video.currentTime = 3.07;
    h.recording.drawFrame(1200);
    assert.equal(comp.draws.length, 2);
    assert.equal(h.recording.getState().hintActive, false);
    assert.equal(h.recording.getState().status, 'recording');
    assert.ok(h.rotateHint.clearCalls >= 2);
    const hintsAtClear = comp.hints.length;
    h.recording.drawFrame(1300);
    assert.equal(comp.hints.length, hintsAtClear);
    assert.equal(comp.draws.length, 3);
    assert.equal(h.showStarts, 1);
  });

  it('旋转横屏引导加载失败：跳过引导、提示并由外层开始演出', async () => {
    const h = setup({
      selection: { orientation: 'rotated', quality: 'qhd' },
      hintReady: false,
    });
    await h.recording.confirm();
    assert.deepEqual(h.toasts, [['旋转引导视频加载失败，已跳过引导', 4200]]);
    assert.deepEqual(h.tracks, [
      ['record_start', { orientation: 'rotated', quality: 'qhd', hint_ok: false }],
    ]);
    assert.deepEqual(h.recording.getState().meta, { orientation: 'rotated', quality: 'qhd', hint_ok: false });
    assert.equal(h.recording.getState().hintActive, false);
    assert.equal(h.begins, 1);
    assert.ok(!callNames(h).includes('hideIntro'));
    assert.equal(h.dialog.forceCloseCalls, 0);
    assert.ok(!callNames(h).includes('stopBgm'));
    assert.ok(!callNames(h).includes('unlock'));
    assert.equal(h.sfxMuted, false);
    assert.equal(h.rotateHint.prepareCalls, 1);

    const comp = h.compositors[0];
    assert.equal(comp.width, 1440);
    assert.equal(comp.height, 2560);
    h.recording.drawFrame(1000);
    assert.equal(comp.draws.length, 1);
    assert.equal(comp.draws[0][5], true);

    const h2 = setup({
      selection: { orientation: 'rotated', quality: 'hd' },
      prepareThrows: true,
    });
    await h2.recording.confirm();
    assert.deepEqual(h2.toasts, [['旋转引导视频加载失败，已跳过引导', 4200]]);
    assert.deepEqual(h2.tracks, [
      ['record_start', { orientation: 'rotated', quality: 'hd', hint_ok: false }],
    ]);
    assert.equal(h2.begins, 1);
  });

  it('旋转横屏引导无法播放时：首帧检测卡住并立即开始演出', async () => {
    const h = setup({
      selection: { orientation: 'rotated', quality: 'hd' },
      hintReady: true,
      hintDuration: 2,
      playReject: true,
    });
    await h.recording.confirm();
    assert.equal(h.recording.getState().hintActive, true);
    assert.equal(h.begins, 0);
    await Promise.resolve();
    h.recording.drawFrame(1000);
    assert.equal(h.showStarts, 1);
    assert.equal(h.recording.getState().hintActive, false);
    assert.equal(h.recording.getState().status, 'recording');
    const comp = h.compositors[0];
    assert.equal(comp.draws.length, 1);
    assert.equal(comp.draws[0][5], true);
  });

  it('准备阶段页面进入后台：中止准备、保留弹窗并在恢复可见后消费提示，不记录失败埋点', async () => {
    const fs = deferred();
    const h = setup({
      selection: { orientation: 'landscape', quality: 'hd' },
      requestFullscreen: (doc) => {
        doc.fullscreenElement = doc.documentElement;
        return fs.promise;
      },
    });
    const pending = h.recording.confirm();
    assert.equal(h.recording.isPreparing(), true);
    assert.equal(h.recording.handleBackgroundDuringPrepare(), true);
    assert.ok(callNames(h).includes('stopBgm'));
    assert.ok(callNames(h).includes('stopCrowd'));
    assert.equal(h.recording.isActive(), false);
    assert.equal(h.recording.getState().setupInterrupted, true);
    assert.equal(h.recording.getState().pendingInterruptToast, true);
    assert.equal(h.dialog.forceCloseCalls, 0);
    assert.equal(h.recording.handleBackgroundDuringPrepare(), false);

    fs.resolve();
    await pending;
    assert.equal(h.begins, 0);
    assert.deepEqual(h.tracks, []);
    assert.deepEqual(h.toasts, []);
    assert.ok(!h.calls.some((c) => Array.isArray(c) && c[0] === 'recorder.start'));
    assert.deepEqual(h.dialog.busyCalls, [true, false]);
    assert.equal(h.recording.isActive(), false);
    assert.equal(h.recording.getState().setupInterrupted, false);
    assert.equal(h.recording.getState().pendingInterruptToast, true);
    assert.ok(h.calls.filter((c) => Array.isArray(c) && c[0] === 'restoreAfterRecording').length >= 1);
    assert.ok(h.audioMixReleased <= 1);

    assert.equal(h.recording.consumeInterruptToast(), true);
    assert.equal(h.recording.getState().pendingInterruptToast, false);
    assert.equal(h.recording.consumeInterruptToast(), false);
  });

  it('录制中页面进入后台：记录 interrupted、回到重播并保留中断提示', async () => {
    const h = setup({ selection: { orientation: 'landscape', quality: 'hd' } });
    await h.recording.confirm();
    h.show.setRunning(true);
    assert.equal(h.recording.abortForBackground(), true);

    assert.deepEqual(h.tracks.at(-1), [
      'record_failed',
      { orientation: 'landscape', quality: 'hd', reason: 'interrupted' },
    ]);
    assert.equal(h.abortCount, 1);
    assert.equal(h.dialog.forceCloseCalls, 1);
    assert.equal(h.recorder.active, false);
    assert.ok(callNames(h).includes('recorder.cancel'));
    assert.equal(h.recording.isActive(), false);
    assert.equal(h.audioMixReleased, 1);
    assert.ok(!h.classSet.has('recording'));
    assert.ok(h.calls.some((c) => Array.isArray(c) && c[0] === 'restoreAfterRecording' && c[1] === false));
    assert.equal(h.recording.getState().pendingInterruptToast, true);
    const trackCount = h.tracks.length;
    assert.equal(h.recording.abortForBackground(), false);
    assert.equal(h.tracks.length, trackCount);
    assert.equal(h.recording.consumeInterruptToast(), true);
  });

  it('录制结尾渐暗：冻结快照、渐暗到黑、保持黑帧后仅触发一次结束回调', async () => {
    const h = setup({ selection: { orientation: 'landscape', quality: 'hd' } });
    await h.recording.confirm();
    let finishCount = 0;
    h.setNow(5000);
    assert.equal(h.recording.startFade(() => finishCount++), true);
    const comp = h.compositors[0];

    h.recording.drawFrame(7000);
    assert.equal(comp.snapshots, 1);
    assert.equal(comp.draws.length, 1);
    assert.deepEqual(comp.fades, [0]);
    assert.equal(finishCount, 0);

    h.recording.drawFrame(7750);
    assert.equal(comp.snapshots, 1);
    assert.equal(comp.draws.length, 1);
    assert.equal(comp.fades.at(-1), 0.5);
    assert.equal(finishCount, 0);

    h.recording.drawFrame(8500);
    assert.equal(comp.fades.at(-1), 1);
    assert.equal(finishCount, 0);

    h.recording.drawFrame(8700);
    assert.equal(comp.fades.at(-1), 1);
    assert.equal(finishCount, 1);

    h.recording.drawFrame(9000);
    assert.equal(finishCount, 1);
    assert.equal(comp.snapshots, 1);
    assert.equal(comp.draws.length, 1);
    assert.equal(comp.fades.length, 5);

    // 暂停录制后不再推进渐暗
    h.recording.stopRecorder();
    assert.equal(h.recording.startFade(() => {}), false);
    const fadesBefore = comp.fades.length;
    h.recording.drawFrame(9500);
    assert.equal(comp.fades.length, fadesBefore);
  });

  it('准备阶段 doc.visibilityState 已隐藏时直接中止，不创建录制流', async () => {
    const h = setup({ selection: { orientation: 'landscape', quality: 'hd' } });
    h.doc.visibilityState = 'hidden';
    await h.recording.confirm();
    assert.equal(h.begins, 0);
    assert.deepEqual(h.tracks, []);
    assert.ok(!callNames(h).includes('createRecordingStream'));
    assert.equal(h.audioMixReleased, 0);
    assert.equal(h.recording.getState().pendingInterruptToast, false);
    assert.deepEqual(h.dialog.busyCalls, [true, false]);
  });
});
