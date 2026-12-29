import { RECORD_FADE, ROTATE_HINT } from '../../../config/recording.js';
import { CanvasRecorder } from '../infrastructure/CanvasRecorder.js';
import { StageCompositor } from '../infrastructure/StageCompositor.js';
import {
  resolveRecordingMode,
  targetLayoutForMode,
  resolveRecordProfile,
  recordingCssSize,
} from '../domain/profiles.js';
import {
  createInitialRecordingState,
  reduceRecording,
  isRecordingActive,
  isPreparingRecording,
  isRecordingSession,
} from '../domain/sessionMachine.js';

const RECORD_ABORTED = Symbol('record-aborted');

export function createRecordingController({
  stage,
  audio,
  audioReady = Promise.resolve(),
  toast,
  track = () => {},
  show,
  dialog,
  rotateHint,
  beginShow,
  hideIntro = () => {},
  startBtn = null,
  replayBtn = null,
  canvasRecorderFactory = (opts) => new CanvasRecorder(opts),
  CompositorClass = StageCompositor,
  doc = document,
  performanceObj = performance,
  requestFrame = (cb) => requestAnimationFrame(cb),
}) {
  let state = createInitialRecordingState();
  let recordMode = 'landscape';
  let recordCss = { w: 1920, h: 1080 };
  let compositor = null;
  let audioMix = null;
  let recordFade = null;
  let hint = null;
  let lastEndedMeta = null;

  const dispatch = (event) => {
    state = reduceRecording(state, event);
  };

  function clearHint() {
    if (rotateHint) rotateHint.clear();
    hint = null;
    dispatch({ type: 'HINT_ENDED' });
  }

  function restoreStageVisual() {
    recordMode = 'landscape';
    recordFade = null;
    clearHint();
    audio.setSfxMuted(false);
    if (compositor) compositor.clearFade();
    doc.documentElement.classList.remove('recording');
    if (doc.fullscreenElement && doc.exitFullscreen) {
      try {
        const p = doc.exitFullscreen();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        /* ignore */
      }
    }
    if (audioMix) {
      try {
        audioMix.release();
      } catch {
        /* ignore */
      }
      audioMix = null;
    }
    stage.restoreAfterRecording(show.isRunning());
  }

  const recorder = canvasRecorderFactory({
    onSaved: (name) => {
      const meta = lastEndedMeta;
      lastEndedMeta = null;
      if (meta) track('record_saved', { ...meta });
      toast.show(`录屏已保存：${name}`, 5600);
    },
    onFail: (text) => {
      const meta = lastEndedMeta;
      lastEndedMeta = null;
      if (meta) track('record_failed', { ...meta, reason: 'no_data' });
      toast.show(text, 4800);
    },
    onEnd: () => {
      lastEndedMeta = state.meta;
      dispatch({ type: 'RECORDER_FINISHED' });
      restoreStageVisual();
    },
  });

  function drawRecordScene() {
    if (!compositor) return;
    compositor.draw(
      stage.renderer.domElement,
      show.getPhotoCards(),
      recordCss.w,
      recordCss.h,
      stage.layout.photo,
      recordMode === 'rotated',
    );
  }

  async function confirm() {
    if (isRecordingActive(state)) return;
    const selection = dialog.getSelection();
    dialog.setBusy(true);
    dispatch({ type: 'CONFIRM', selection });
    let ok = false;
    let hintActive = false;
    let aborted = false;
    try {
      const checkpoint = () => {
        if (state.setupInterrupted || doc.visibilityState === 'hidden') throw RECORD_ABORTED;
      };
      checkpoint();
      const mode = resolveRecordingMode(selection.orientation);
      const targetLayout = targetLayoutForMode(mode);
      const prof = resolveRecordProfile(selection.orientation, selection.quality);
      if (stage.layoutKey !== targetLayout) stage.applyLayout(targetLayout);
      recordMode = mode;
      clearHint();
      let fsReq = null;
      try {
        fsReq = doc.documentElement.requestFullscreen ? doc.documentElement.requestFullscreen() : null;
      } catch {
        fsReq = null;
      }
      stage.applyRecordingStage(prof);
      if (fsReq) {
        try {
          await fsReq;
        } catch {
          /* 全屏不可用（如无头/被拒绝）时按当前舞台尺寸继续录制 */
        }
      }
      checkpoint();
      await new Promise((resolve) => requestFrame(() => requestFrame(resolve)));
      checkpoint();

      doc.documentElement.classList.add('recording');
      const box = stage.layoutStageBox();
      recordCss = recordingCssSize(prof, box);
      if (!compositor || compositor.width !== prof.width || compositor.height !== prof.height) {
        compositor = new CompositorClass(prof.width, prof.height);
      }

      let hintDuration = 0;
      if (mode === 'rotated') {
        let hintOk = false;
        try {
          hintOk = await rotateHint.prepare();
        } catch {
          hintOk = false;
        }
        checkpoint();
        if (hintOk) hintDuration = rotateHint.duration();
        else toast.show('旋转引导视频加载失败，已跳过引导', 4200);
      }

      if (mode === 'rotated' && hintDuration > 0) {
        audio.stopBgm();
        audio.stopCrowd();
        audio.setSfxMuted(true);
        try {
          await audioReady;
          await audio.unlock();
        } catch {
          /* ignore */
        }
        checkpoint();
        if (compositor) {
          try {
            compositor.drawHint(rotateHint.getVideo(), 1);
          } catch {
            /* ignore */
          }
        }
      }

      checkpoint();
      audioMix = audio.createRecordingStream();
      ok = recorder.start(compositor.canvas, audioMix, prof);
      const recordMeta = { orientation: mode, quality: selection.quality };
      if (mode === 'rotated') recordMeta.hint_ok = hintDuration > 0;
      if (!ok) {
        track('record_failed', { ...recordMeta, reason: 'start_failed' });
        dispatch({ type: 'PREPARE_FAILED' });
        restoreStageVisual();
      } else {
        dispatch({ type: 'PREPARED', meta: recordMeta, hintActive: mode === 'rotated' && hintDuration > 0 });
        track('record_start', { ...recordMeta });
        if (mode === 'rotated' && hintDuration > 0) {
          hintActive = true;
          hideIntro();
          dialog.forceClose();
          hint = {
            duration: hintDuration,
            crossfade: Math.min(ROTATE_HINT.crossfade, hintDuration),
            showStarted: false,
            playFailed: false,
            lastCt: 0,
            lastMoveAt: 0,
          };
          const v = rotateHint.getVideo();
          if (v) {
            try {
              compositor.drawHint(v, 1);
            } catch {
              /* ignore */
            }
            rotateHint.setPreview(1);
            try {
              const p = v.play();
              if (p && typeof p.catch === 'function') {
                p.catch(() => {
                  if (hint) hint.playFailed = true;
                });
              }
            } catch {
              hint.playFailed = true;
            }
          }
        }
      }
    } catch (err) {
      if (err !== RECORD_ABORTED) throw err;
      aborted = true;
      dispatch({ type: 'PREPARE_ABORTED' });
      restoreStageVisual();
    } finally {
      dialog.setBusy(false);
    }
    if (aborted) return;
    if (hintActive) return;
    beginShow();
    if (!ok) toast.show('未能开启录屏，直接开始播放', 4200);
  }

  function handleBackgroundDuringPrepare() {
    if (!isPreparingRecording(state)) return false;
    dispatch({ type: 'PAGE_HIDDEN' });
    audio.stopBgm();
    audio.stopCrowd();
    restoreStageVisual();
    return true;
  }

  function abortForBackground() {
    if (!recorder.active) return false;
    const meta = state.meta;
    dispatch({ type: 'PAGE_HIDDEN' });
    if (meta) track('record_failed', { ...meta, reason: 'interrupted' });
    show.abortToReplay();
    dialog.forceClose();
    recorder.cancel();
    return true;
  }

  function consumeInterruptToast() {
    if (!state.pendingInterruptToast) return false;
    dispatch({ type: 'CONSUME_INTERRUPT_TOAST' });
    return true;
  }

  function openRecordAsk(source = 'start') {
    const isReplay = source === 'replay';
    const opened = dialog.open({
      returnFocus: isReplay ? replayBtn || startBtn : startBtn,
      layoutKey: stage.layoutKey,
    });
    if (!opened) return false;
    track('record_ask_open', { entry: isReplay ? 'replay' : 'start' });
    return true;
  }

  function startFade(finish) {
    if (!isRecordingActive(state) || !compositor) return false;
    recordFade = {
      startMs: performanceObj.now(),
      durMs: RECORD_FADE.duration * 1000,
      holdMs: RECORD_FADE.holdBlack * 1000,
      snapped: false,
      finished: false,
      finish,
    };
    return true;
  }

  function drawFrame(now) {
    if (!isRecordingActive(state) || !compositor) return;
    if (recordFade) {
      if (!recordFade.snapped) {
        drawRecordScene();
        compositor.snapshot();
        recordFade.snapped = true;
        recordFade.startMs = now;
      }
      const elapsed = Math.max(0, now - recordFade.startMs);
      const alpha = recordFade.durMs > 0 ? Math.min(1, elapsed / recordFade.durMs) : 1;
      compositor.drawFade(alpha);
      if (!recordFade.finished && elapsed >= recordFade.durMs + recordFade.holdMs) {
        recordFade.finished = true;
        recordFade.finish();
      }
    } else if (hint) {
      const h = hint;
      const v = rotateHint.getVideo();
      const crossStart = Math.max(0, h.duration - h.crossfade);
      const ct = v ? v.currentTime : h.duration;
      if (!h.lastMoveAt) h.lastMoveAt = now;
      if (ct > h.lastCt + 0.001 || ct < h.lastCt - 0.05) {
        h.lastCt = ct;
        h.lastMoveAt = now;
      }
      const ended = !v || v.ended;
      const stalled = h.playFailed || (!ended && now - h.lastMoveAt > 1600);
      if (stalled) {
        if (!h.showStarted) {
          h.showStarted = true;
          show.startShow();
        }
        drawRecordScene();
        clearHint();
      } else if (!h.showStarted && ct < crossStart) {
        compositor.drawHint(v, 1);
        rotateHint.setPreview(1);
      } else {
        if (!h.showStarted) {
          h.showStarted = true;
          show.startShow();
        }
        drawRecordScene();
        const k = ended
          ? 1
          : h.crossfade > 0
            ? Math.min(1, Math.max(0, (ct - crossStart) / h.crossfade))
            : 1;
        const hintAlpha = 1 - k;
        if (hintAlpha > 0.001) {
          compositor.drawHint(v, hintAlpha);
          rotateHint.setPreview(hintAlpha);
        }
        if (k >= 1) clearHint();
      }
    } else {
      drawRecordScene();
    }
  }

  return {
    confirm,
    openRecordAsk,
    closeRecordAsk: () => dialog.close(),
    forceCloseAsk: () => dialog.forceClose(),
    syncLayout: (key) => dialog.syncLayout(key),
    handleBackgroundDuringPrepare,
    abortForBackground,
    consumeInterruptToast,
    startFade,
    stopRecorder: () => recorder.stop(),
    drawFrame,
    updateCssBox: (box) => {
      recordCss = { w: box.w, h: box.h };
    },
    isActive: () => isRecordingActive(state),
    isPreparing: () => isPreparingRecording(state),
    isRecording: () => isRecordingSession(state),
    canFade: () => !!compositor,
    getState: () => state,
  };
}
