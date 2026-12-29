import assets from 'virtual:assets';
import builtinBeats from './beats.json';
import { BGM } from './config/show.js';
import { trackEvent } from './shared/analytics.js';
import { createToast } from './shared/toast.js';
import { createReplayActions } from './shared/replayActions.js';
import { AudioManager } from './shared/audio/AudioManager.js';
import { createStage } from './features/stage/ThreeStage.js';
import { createShowPatterns } from './features/show/application/showPatterns.js';
import { createShowController } from './features/show/application/showController.js';
import { createMediaLibrary } from './features/media/application/mediaLibrary.js';
import * as mediaRepository from './features/media/infrastructure/mediaRepository.js';
import { processPhotoFile } from './features/media/infrastructure/photoProcessor.js';
import { createMediaPanel } from './features/media/ui/mediaPanel.js';
import { CanvasRecorder } from './features/recording/infrastructure/CanvasRecorder.js';
import { createRecordDialog } from './features/recording/ui/recordDialog.js';
import { createRotateHintVideo } from './features/recording/ui/rotateHintVideo.js';
import { createRecordingController } from './features/recording/application/recordingController.js';
import { createVisibilityCoordinator } from './features/recording/application/visibilityCoordinator.js';

const introEl = document.getElementById('intro');
const startBtn = document.getElementById('startBtn');
const replayBtn = document.getElementById('replayBtn');
const replayMediaBtn = document.getElementById('replayMediaBtn');
const replayActionsEl = document.getElementById('replayActions');
const mediaModalEl = document.getElementById('mediaModal');
const toastEl = document.getElementById('toast');

const audio = new AudioManager({
  bgm: assets.bgm,
  crowd: assets.crowd,
  booms: assets.booms,
  launches: assets.launches,
  bgmVolume: BGM.volume,
  bgmFadeIn: BGM.fadeIn,
});
const audioReady = audio.init();

const stage = createStage({ audio });
const toast = createToast({ toastEl, replayActionsEl, mediaModalEl });
const replayActions = createReplayActions({ replayActionsEl, replayBtn, replayMediaBtn });

let mediaPanel = null;
let showController = null;
let recordingController = null;
let recordDialog = null;
let rotateHint = null;

const mediaLibrary = createMediaLibrary({
  repository: mediaRepository,
  photoProcessor: { processPhotoFile },
  audio,
  audioReady,
  notify: (text, ms) => toast.show(text, ms),
  setPhotoWarning: (text) => mediaPanel?.setPhotoWarning(text),
  onChange: () => mediaPanel?.render(),
  isPhotoDragActive: () => mediaPanel?.isDragging() ?? false,
  builtinBeats,
});

mediaPanel = createMediaPanel({ mediaLibrary, toast, audio });
mediaPanel.render();

const patternsStore = createShowPatterns({ stage });
showController = createShowController({
  stage,
  audio,
  toast,
  replayActions,
  mediaLibrary,
  patternsStore,
  getRecording: () => recordingController,
});

rotateHint = createRotateHintVideo();
recordDialog = createRecordDialog({
  onConfirm: () => recordingController.confirm(),
  onDirect: () => beginShow(),
  isSupported: () => CanvasRecorder.supported(),
  initialLayoutKey: stage.layoutKey,
});

recordingController = createRecordingController({
  stage,
  audio,
  audioReady,
  toast,
  track: trackEvent,
  show: showController,
  dialog: recordDialog,
  rotateHint,
  beginShow,
  hideIntro: () => introEl.classList.add('hidden'),
  startBtn,
  replayBtn,
});

function checkShowReady(returnToIntro = false) {
  const result = mediaLibrary.checkShowReady({ returnToIntro });
  if (result.ok) return true;
  if (result.goIntro) introEl.classList.remove('hidden');
  if (result.openMedia) mediaPanel.open();
  toast.show(result.toast, result.ms);
  return false;
}

async function beginShow() {
  if (!checkShowReady(true)) return;
  const wasRecording = recordingController.isActive();
  await audio.unlock();
  await audioReady;
  if (document.visibilityState === 'hidden') return;
  if (wasRecording && !recordingController.isActive()) return;
  introEl.classList.add('hidden');
  recordingController.forceCloseAsk();
  if (!recordingController.isActive()) stage.syncOrientation();
  showController.startShow();
}

startBtn.addEventListener('click', () => {
  if (startBtn.disabled) return;
  const state = mediaLibrary.getState();
  if (state.photoCount === 0) {
    toast.show('请先上传至少 1 张照片', 3600);
    return;
  }
  if (state.pendingBgm || state.pendingBeats) {
    mediaPanel.open();
    toast.show(
      state.pendingBeats && !state.pendingBgm
        ? '请先补传对应的 BGM，或恢复内置音乐'
        : '自定义音乐尚未启用成功，请重新上传或恢复内置音乐',
      4600,
    );
    return;
  }
  if (!recordingController.openRecordAsk('start')) beginShow();
});

replayBtn.addEventListener('click', async () => {
  if (!checkShowReady()) return;
  if (recordingController.openRecordAsk('replay')) return;
  if (!recordingController.isActive()) stage.syncOrientation();
  await audioReady;
  if (document.visibilityState === 'hidden') return;
  showController.startShow();
});

window.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  if (mediaPanel.handleEscape()) return;
  recordDialog.handleEscape();
});

window.addEventListener('resize', () => {
  if (recordingController.isActive()) {
    const box = stage.layoutStageBox();
    recordingController.updateCssBox(box);
    showController.refreshPhotoCardSizes();
    return;
  }
  if (showController.isRunning()) {
    stage.updateViewport();
    return;
  }
  stage.syncOrientation();
});

stage.onLayoutChange((key) => recordingController.syncLayout(key));

const visibilityCoordinator = createVisibilityCoordinator({
  document,
  audio,
  show: showController,
  recording: recordingController,
  toast,
});
document.addEventListener('visibilitychange', visibilityCoordinator.handleVisibilityChange);

stage.applyLayout(stage.layoutKey);
mediaLibrary.init();
rotateHint.ensureLoaded();

const clock = { last: performance.now(), time: 0 };

function frame(now) {
  const dt = Math.min(Math.max((now - clock.last) / 1000, 0), 0.05);
  clock.last = now;
  clock.time += dt;

  showController.update(dt);
  stage.update(dt, clock.time);
  showController.updateVisuals(dt);
  stage.render();
  recordingController.drawFrame(now);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
