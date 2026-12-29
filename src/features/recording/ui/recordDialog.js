import { QUALITY_TEXT } from '../../../config/recording.js';
import { is4kOptIn } from '../domain/profiles.js';

export function createRecordDialog({
  onConfirm = () => {},
  onDirect = () => {},
  isSupported = () => true,
  initialLayoutKey = 'landscape',
  search = window.location.search,
} = {}) {
  const recordAskEl = document.getElementById('recordAsk');
  const recordCloseBtn = document.getElementById('recordCloseBtn');
  const recordYesBtn = document.getElementById('recordYes');
  const recordNoBtn = document.getElementById('recordNo');
  const qualityGroupEl = document.querySelector('.record-quality');
  const quality4kBtn = qualityGroupEl ? qualityGroupEl.querySelector('.quality-opt[data-quality="4k"]') : null;
  if (quality4kBtn) {
    if (is4kOptIn(search)) {
      quality4kBtn.hidden = false;
      qualityGroupEl.classList.add('has-4k');
    } else {
      quality4kBtn.remove();
    }
  }
  const qualityBtns = Array.from(document.querySelectorAll('.quality-opt'));
  const orientationBtns = Array.from(document.querySelectorAll('.orientation-opt'));
  const startBtn = document.getElementById('startBtn');

  let currentLayoutKey = initialLayoutKey;
  let recordQuality = 'hd';
  let recordOrientation = initialLayoutKey;
  let recordOrientationTouched = false;
  let returnFocus = startBtn;
  let busy = false;

  function updateQualityLabels() {
    const texts = QUALITY_TEXT[recordOrientation] || QUALITY_TEXT[currentLayoutKey];
    for (const btn of qualityBtns) {
      const text = texts[btn.dataset.quality];
      if (!text) continue;
      btn.querySelector('.q-name').textContent = text[0];
      btn.querySelector('.q-meta').textContent = text[1];
    }
  }

  function updateOrientationUI() {
    for (const btn of orientationBtns) {
      const on = btn.dataset.orientation === recordOrientation;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', on ? 'true' : 'false');
    }
  }

  function setBusy(value) {
    busy = !!value;
    recordCloseBtn.disabled = busy;
    recordYesBtn.disabled = busy;
    recordNoBtn.disabled = busy;
  }

  function syncLayout(layoutKey) {
    currentLayoutKey = layoutKey;
    if (!recordOrientationTouched) recordOrientation = layoutKey;
    updateOrientationUI();
    updateQualityLabels();
  }

  function open({ returnFocus: focusEl = startBtn, layoutKey = currentLayoutKey } = {}) {
    if (!isSupported()) return false;
    returnFocus = focusEl;
    currentLayoutKey = layoutKey;
    if (!recordOrientationTouched) recordOrientation = layoutKey;
    updateOrientationUI();
    updateQualityLabels();
    recordAskEl.classList.remove('hidden');
    return true;
  }

  function close() {
    if (busy || recordAskEl.classList.contains('hidden')) return false;
    recordAskEl.classList.add('hidden');
    const target = returnFocus && !returnFocus.hidden ? returnFocus : startBtn;
    if (target && typeof target.focus === 'function') target.focus();
    return true;
  }

  function forceClose() {
    recordAskEl.classList.add('hidden');
  }

  function handleEscape() {
    if (recordAskEl.classList.contains('hidden')) return false;
    close();
    return true;
  }

  recordCloseBtn.addEventListener('click', close);
  recordAskEl.addEventListener('click', (e) => {
    if (e.target === recordAskEl) close();
  });

  recordYesBtn.addEventListener('click', () => {
    if (busy) return;
    onConfirm();
  });

  recordNoBtn.addEventListener('click', () => {
    if (busy) return;
    onDirect();
  });

  orientationBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (busy) return;
      const next = btn.dataset.orientation;
      recordOrientation = next === 'portrait' || next === 'rotated' ? next : 'landscape';
      recordOrientationTouched = true;
      updateOrientationUI();
      updateQualityLabels();
    });
  });

  qualityBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      if (busy) return;
      recordQuality = btn.dataset.quality || 'hd';
      qualityBtns.forEach((b) => {
        const on = b === btn;
        b.classList.toggle('active', on);
        b.setAttribute('aria-checked', on ? 'true' : 'false');
      });
    });
  });

  updateOrientationUI();
  updateQualityLabels();

  return {
    open,
    close,
    forceClose,
    setBusy,
    syncLayout,
    handleEscape,
    isOpen: () => !recordAskEl.classList.contains('hidden'),
    getSelection: () => ({ orientation: recordOrientation, quality: recordQuality }),
  };
}
