import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RECORDING_STATUS,
  createInitialRecordingState,
  initialRecordingState,
  reduceRecording,
  isRecordingActive,
  isPreparingRecording,
  isRecordingSession,
} from '../../src/features/recording/domain/sessionMachine.js';

const meta = { orientation: 'rotated', quality: 'hd', hint_ok: true };
const selection = { orientation: 'rotated', quality: 'hd' };

function recording() {
  let s = createInitialRecordingState();
  s = reduceRecording(s, { type: 'CONFIRM', selection });
  s = reduceRecording(s, { type: 'PREPARED', meta, hintActive: true });
  return s;
}

describe('recording/domain/sessionMachine', () => {
  it('初始状态与选择器', () => {
    assert.deepEqual(createInitialRecordingState(), {
      status: RECORDING_STATUS.IDLE,
      selection: null,
      meta: null,
      hintActive: false,
      setupInterrupted: false,
      pendingInterruptToast: false,
    });
    assert.deepEqual(initialRecordingState, createInitialRecordingState());
    const s = createInitialRecordingState();
    assert.equal(isRecordingActive(s), false);
    assert.equal(isPreparingRecording(s), false);
    assert.equal(isRecordingSession(s), false);
  });

  it('CONFIRM → PREPARED → RECORDER_FINISHED 完整生命周期', () => {
    const idle = createInitialRecordingState();
    const preparing = reduceRecording(idle, { type: 'CONFIRM', selection });
    assert.notEqual(preparing, idle);
    assert.equal(idle.status, 'idle');
    assert.equal(preparing.status, 'preparing');
    assert.deepEqual(preparing.selection, selection);
    assert.notEqual(preparing.selection, selection);
    assert.equal(isRecordingActive(preparing), true);
    assert.equal(isPreparingRecording(preparing), true);
    assert.equal(isRecordingSession(preparing), false);

    const rec = reduceRecording(preparing, { type: 'PREPARED', meta, hintActive: true });
    assert.equal(rec.status, 'recording');
    assert.deepEqual(rec.meta, meta);
    assert.notEqual(rec.meta, meta);
    assert.equal(rec.hintActive, true);
    assert.equal(isRecordingSession(rec), true);
    assert.equal(isPreparingRecording(rec), false);

    const ended = reduceRecording(rec, { type: 'RECORDER_FINISHED' });
    assert.equal(ended.status, 'idle');
    assert.equal(ended.meta, null);
    assert.equal(ended.hintActive, false);
    assert.equal(isRecordingActive(ended), false);
  });

  it('非法状态下的 CONFIRM / PREPARED / PREPARE_FAILED / HINT_ENDED 不破坏状态', () => {
    const idle = createInitialRecordingState();
    assert.equal(reduceRecording(idle, { type: 'PREPARED', meta }), idle);
    assert.equal(reduceRecording(idle, { type: 'PREPARE_FAILED' }), idle);
    assert.equal(reduceRecording(idle, { type: 'HINT_ENDED' }), idle);

    let preparing = reduceRecording(idle, { type: 'CONFIRM', selection });
    assert.equal(reduceRecording(preparing, { type: 'CONFIRM', selection: { orientation: 'landscape', quality: '4k' } }), preparing);
    assert.equal(reduceRecording(preparing, { type: 'HINT_ENDED' }), preparing);

    const rec = recording();
    assert.equal(reduceRecording(rec, { type: 'CONFIRM', selection }), rec);
    assert.equal(reduceRecording(rec, { type: 'PREPARE_FAILED' }), rec);
    assert.equal(reduceRecording(rec, { type: 'PREPARED', meta }), rec);
    assert.equal(reduceRecording(rec, null), rec);
    assert.equal(reduceRecording(rec, {}), rec);
    assert.equal(reduceRecording(rec, { type: 'UNKNOWN' }), rec);
  });

  it('CONFIRM 重置上次会话标记；PREPARE_FAILED 回到 idle 且清空 meta', () => {
    let s = createInitialRecordingState();
    s = reduceRecording(s, { type: 'CONFIRM', selection });
    s = reduceRecording(s, { type: 'PAGE_HIDDEN' });
    assert.equal(s.pendingInterruptToast, true);
    assert.equal(s.setupInterrupted, true);

    const restart = reduceRecording(s, { type: 'CONFIRM', selection: { orientation: 'landscape', quality: 'hd' } });
    assert.equal(restart.status, 'preparing');
    assert.equal(restart.pendingInterruptToast, false);
    assert.equal(restart.setupInterrupted, false);

    const failed = reduceRecording(restart, { type: 'PREPARE_FAILED' });
    assert.equal(failed.status, 'idle');
    assert.equal(failed.meta, null);
    assert.equal(failed.hintActive, false);
    assert.equal(failed.setupInterrupted, false);
  });

  it('HINT_ENDED 仅结束录制中的引导标记', () => {
    const rec = recording();
    const ended = reduceRecording(rec, { type: 'HINT_ENDED' });
    assert.equal(ended.status, 'recording');
    assert.equal(ended.hintActive, false);
    assert.equal(ended.meta, rec.meta);
    assert.equal(reduceRecording(ended, { type: 'HINT_ENDED' }), ended);

    const noHint = reduceRecording(
      reduceRecording(createInitialRecordingState(), { type: 'CONFIRM', selection }),
      { type: 'PREPARED', meta: { orientation: 'landscape', quality: 'hd' }, hintActive: false },
    );
    assert.equal(reduceRecording(noHint, { type: 'HINT_ENDED' }), noHint);
  });

  it('PAGE_HIDDEN 在准备中/录制中回到 idle 并排队中断提示', () => {
    const idle = createInitialRecordingState();
    assert.equal(reduceRecording(idle, { type: 'PAGE_HIDDEN' }), idle);

    const preparing = reduceRecording(idle, { type: 'CONFIRM', selection });
    const abortPrepare = reduceRecording(preparing, { type: 'PAGE_HIDDEN' });
    assert.equal(abortPrepare.status, 'idle');
    assert.equal(abortPrepare.meta, null);
    assert.equal(abortPrepare.hintActive, false);
    assert.equal(abortPrepare.setupInterrupted, true);
    assert.equal(abortPrepare.pendingInterruptToast, true);

    const rec = recording();
    const abortRecord = reduceRecording(rec, { type: 'PAGE_HIDDEN' });
    assert.equal(abortRecord.status, 'idle');
    assert.equal(abortRecord.meta, null);
    assert.equal(abortRecord.hintActive, false);
    assert.equal(abortRecord.setupInterrupted, false);
    assert.equal(abortRecord.pendingInterruptToast, true);
  });

  it('PREPARE_ABORTED 清除中断标记但保留待弹出提示', () => {
    // 准备中被隐藏：PAGE_HIDDEN 后再收到 PREPARE_ABORTED
    let s = reduceRecording(createInitialRecordingState(), { type: 'CONFIRM', selection });
    s = reduceRecording(s, { type: 'PAGE_HIDDEN' });
    const aborted = reduceRecording(s, { type: 'PREPARE_ABORTED' });
    assert.equal(aborted.status, 'idle');
    assert.equal(aborted.setupInterrupted, false);
    assert.equal(aborted.pendingInterruptToast, true);

    // 已回到 idle 且无中断标记时是空操作
    const clean = createInitialRecordingState();
    assert.equal(reduceRecording(clean, { type: 'PREPARE_ABORTED' }), clean);

    // 仍在 preparing 时也能安全中止
    const preparing = reduceRecording(clean, { type: 'CONFIRM', selection });
    const aborted2 = reduceRecording(preparing, { type: 'PREPARE_ABORTED' });
    assert.equal(aborted2.status, 'idle');
    assert.equal(aborted2.meta, null);
  });

  it('RECORDER_FINISHED 保留中断提示并清理残留标记', () => {
    const clean = createInitialRecordingState();
    assert.equal(reduceRecording(clean, { type: 'RECORDER_FINISHED' }), clean);

    // 中断后 cancel() 触发 onEnd 时不能吞掉待弹出的提示
    let interrupted = reduceRecording(recording(), { type: 'PAGE_HIDDEN' });
    const afterCancel = reduceRecording(interrupted, { type: 'RECORDER_FINISHED' });
    assert.equal(afterCancel.status, 'idle');
    assert.equal(afterCancel.pendingInterruptToast, true);

    let prepareInterrupted = reduceRecording(createInitialRecordingState(), { type: 'CONFIRM', selection });
    prepareInterrupted = reduceRecording(prepareInterrupted, { type: 'PAGE_HIDDEN' });
    const cleared = reduceRecording(prepareInterrupted, { type: 'RECORDER_FINISHED' });
    assert.equal(cleared.setupInterrupted, false);
    assert.equal(cleared.pendingInterruptToast, true);
  });

  it('CONSUME_INTERRUPT_TOAST 只消费一次', () => {
    const clean = createInitialRecordingState();
    assert.equal(reduceRecording(clean, { type: 'CONSUME_INTERRUPT_TOAST' }), clean);
    const interrupted = reduceRecording(createInitialRecordingState(), { type: 'PAGE_HIDDEN' });
    const consumed = reduceRecording(
      reduceRecording(interrupted, { type: 'CONFIRM', selection }),
      { type: 'CONSUME_INTERRUPT_TOAST' },
    );
    assert.equal(consumed.pendingInterruptToast, false);
    assert.equal(reduceRecording(consumed, { type: 'CONSUME_INTERRUPT_TOAST' }), consumed);
  });
});
