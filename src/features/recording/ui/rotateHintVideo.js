import { ROTATE_HINT } from '../../../config/recording.js';

export function createRotateHintVideo({ videoEl } = {}) {
  const v = videoEl || document.getElementById('rotateHintVideo');
  let readyPromise = null;

  function ensureLoaded() {
    if (!v) return Promise.resolve(false);
    if (readyPromise) return readyPromise;
    readyPromise = new Promise((resolve) => {
      let settled = false;
      let timer = 0;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        v.removeEventListener('loadeddata', onReady);
        v.removeEventListener('canplay', onReady);
        v.removeEventListener('error', onFail);
        resolve(ok);
      };
      const onReady = () => finish(true);
      const onFail = () => finish(false);
      timer = setTimeout(() => finish(v.readyState >= 2 && v.videoWidth > 0), ROTATE_HINT.readyTimeout);
      v.addEventListener('loadeddata', onReady);
      v.addEventListener('canplay', onReady);
      v.addEventListener('error', onFail);
      v.muted = true;
      v.playsInline = true;
      if (!v.getAttribute('src')) v.src = ROTATE_HINT.src;
      if (v.readyState >= 2 && v.videoWidth > 0) finish(true);
      else if (v.error) finish(false);
      else {
        try {
          v.load();
        } catch {
          finish(false);
        }
      }
    });
    readyPromise.then((ok) => {
      if (!ok) readyPromise = null;
    });
    return readyPromise;
  }

  async function prepare() {
    let ok = false;
    try {
      ok = await ensureLoaded();
    } catch {
      ok = false;
    }
    if (!ok || !v || v.error || !v.videoWidth) return false;
    try {
      v.pause();
      if (v.currentTime > 0.001) {
        await new Promise((resolve) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            v.removeEventListener('seeked', finish);
            clearTimeout(timer);
            resolve();
          };
          const timer = setTimeout(finish, 400);
          v.addEventListener('seeked', finish);
          v.currentTime = 0;
        });
      }
    } catch {
      return false;
    }
    return v.readyState >= 2 && !v.error;
  }

  function duration() {
    const d = v ? v.duration : 0;
    return Number.isFinite(d) && d > 0.5 ? d : ROTATE_HINT.fallbackDuration;
  }

  function setPreview(alpha) {
    if (!v) return;
    const a = Math.min(1, Math.max(0, alpha));
    v.style.opacity = a <= 0.001 ? '0' : String(a);
  }

  function clear() {
    if (v) {
      try {
        v.pause();
      } catch {
        /* ignore */
      }
      v.style.opacity = '0';
    }
  }

  return {
    ensureLoaded,
    prepare,
    duration,
    setPreview,
    clear,
    getVideo: () => v,
  };
}
