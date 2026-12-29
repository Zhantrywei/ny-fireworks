import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createVisibilityCoordinator } from '../../src/features/recording/application/visibilityCoordinator.js';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup({ preparing = false, recording = false, showRunning = false, interruptToast = false } = {}) {
  const calls = [];
  const doc = { visibilityState: 'visible' };
  const audio = {
    suspendForBackground: () => {
      calls.push('suspend');
    },
    resumeFromBackground: () => {
      calls.push('resume');
    },
  };
  const show = { isRunning: () => showRunning };
  let preparingNow = preparing;
  let recordingNow = recording;
  let hasInterruptToast = interruptToast;
  const recordingApi = {
    isPreparing: () => preparingNow,
    isRecording: () => recordingNow,
    handleBackgroundDuringPrepare: () => {
      calls.push('handleBackgroundDuringPrepare');
      preparingNow = false;
      hasInterruptToast = true;
      return true;
    },
    abortForBackground: () => {
      calls.push('abortForBackground');
      recordingNow = false;
      hasInterruptToast = true;
      return true;
    },
    consumeInterruptToast: () => {
      if (!hasInterruptToast) return false;
      hasInterruptToast = false;
      calls.push('consumeInterruptToast');
      return true;
    },
  };
  const coordinator = createVisibilityCoordinator({
    document: doc,
    audio,
    show,
    recording: recordingApi,
    toast: { show: (msg, ms) => calls.push(['toast', msg, ms]) },
  });
  return {
    coordinator,
    doc,
    calls,
    set: (patch) => {
      if ('preparing' in patch) preparingNow = patch.preparing;
      if ('recording' in patch) recordingNow = patch.recording;
      if ('showRunning' in patch) show.isRunning = () => patch.showRunning;
    },
  };
}

describe('recording/application/visibilityCoordinator', () => {
  it('准备中隐藏页面时交由录屏模块中止准备，不冻结音频', () => {
    const h = setup({ preparing: true });
    h.doc.visibilityState = 'hidden';
    h.coordinator.handleVisibilityChange();
    assert.deepEqual(h.calls, ['handleBackgroundDuringPrepare']);

    h.calls.length = 0;
    h.doc.visibilityState = 'visible';
    h.coordinator.handleVisibilityChange();
    assert.deepEqual(h.calls, [
      'consumeInterruptToast',
      ['toast', '页面进入后台，本次录屏已取消，请重新开始', 5200],
    ]);
  });

  it('录制中隐藏页面时取消录屏，不冻结音频', () => {
    const h = setup({ recording: true, showRunning: true });
    h.doc.visibilityState = 'hidden';
    h.coordinator.handleVisibilityChange();
    assert.deepEqual(h.calls, ['abortForBackground']);

    h.calls.length = 0;
    h.doc.visibilityState = 'visible';
    h.coordinator.handleVisibilityChange();
    assert.deepEqual(h.calls, [
      'consumeInterruptToast',
      ['toast', '页面进入后台，本次录屏已取消，请重新开始', 5200],
    ]);
  });

  it('普通演出隐藏时冻结音频、返回时恢复，仅提示一次', async () => {
    const h = setup({ showRunning: true });
    h.doc.visibilityState = 'hidden';
    h.coordinator.handleVisibilityChange();
    assert.deepEqual(h.calls, []);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(h.calls, ['suspend']);

    h.doc.visibilityState = 'visible';
    h.coordinator.handleVisibilityChange();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(h.calls, ['suspend', 'resume']);

    h.doc.visibilityState = 'visible';
    h.coordinator.handleVisibilityChange();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(h.calls, ['suspend', 'resume']);
  });

  it('音频暂停/恢复按队列串行执行，不并发调用', async () => {
    const events = [];
    const firstSuspend = deferred();
    let suspendCount = 0;
    const doc = { visibilityState: 'visible' };
    const audio = {
      suspendForBackground: () => {
        suspendCount++;
        events.push(`suspend:${suspendCount}:start`);
        if (suspendCount === 1) return firstSuspend.promise.then(() => events.push('suspend:1:end'));
        events.push(`suspend:${suspendCount}:end`);
        return Promise.resolve();
      },
      resumeFromBackground: () => {
        events.push('resume:start');
        events.push('resume:end');
        return Promise.resolve();
      },
    };
    const coordinator = createVisibilityCoordinator({
      document: doc,
      audio,
      show: { isRunning: () => true },
      recording: {
        isPreparing: () => false,
        isRecording: () => false,
        consumeInterruptToast: () => false,
      },
      toast: { show: () => {} },
    });

    doc.visibilityState = 'hidden';
    coordinator.handleVisibilityChange();
    doc.visibilityState = 'visible';
    coordinator.handleVisibilityChange();
    doc.visibilityState = 'hidden';
    coordinator.handleVisibilityChange();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(events, ['suspend:1:start']);

    firstSuspend.resolve();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(events, [
      'suspend:1:start',
      'suspend:1:end',
      'resume:start',
      'resume:end',
      'suspend:2:start',
      'suspend:2:end',
    ]);
  });

  it('空闲隐藏/显示不触发任何动作，显示时无待消费提示也不弹 toast', () => {
    const h = setup();
    h.doc.visibilityState = 'hidden';
    h.coordinator.handleVisibilityChange();
    h.doc.visibilityState = 'visible';
    h.coordinator.handleVisibilityChange();
    assert.deepEqual(h.calls, []);
  });
});
