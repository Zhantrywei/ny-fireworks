// 页面隐藏：普通演出冻结音频时钟，回来接着播；录屏或录制准备期间则取消本次录屏，避免录到后台冻结画面
export function createVisibilityCoordinator({ document, audio, show, recording, toast }) {
  let audioPausedByHide = false;
  let visibilityAudioTask = Promise.resolve();

  function queueAudioVisibilityPause(paused) {
    visibilityAudioTask = visibilityAudioTask.then(async () => {
      if (paused) await audio.suspendForBackground();
      else await audio.resumeFromBackground();
    });
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      if (recording.isPreparing()) {
        recording.handleBackgroundDuringPrepare();
        return;
      }
      if (recording.isRecording()) {
        recording.abortForBackground();
        return;
      }
      if (show.isRunning()) {
        audioPausedByHide = true;
        queueAudioVisibilityPause(true);
      }
      return;
    }
    if (audioPausedByHide) {
      audioPausedByHide = false;
      queueAudioVisibilityPause(false);
    }
    if (recording.consumeInterruptToast()) {
      toast.show('页面进入后台，本次录屏已取消，请重新开始', 5200);
    }
  }

  return { handleVisibilityChange };
}
