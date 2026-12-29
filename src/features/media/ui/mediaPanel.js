import { createBeatsHelp } from './beatsHelp.js';
import { createPhotoDrag } from './photoDrag.js';

export function createMediaPanel({ mediaLibrary, toast, audio }) {
  const openMediaBtn = document.getElementById('openMediaBtn');
  const replayMediaBtn = document.getElementById('replayMediaBtn');
  const mediaModalEl = document.getElementById('mediaModal');
  const closeMediaBtn = document.getElementById('closeMediaBtn');
  const addPhotosBtn = document.getElementById('addPhotosBtn');
  const clearPhotosBtn = document.getElementById('clearPhotosBtn');
  const photoInput = document.getElementById('photoInput');
  const photoGridEl = document.getElementById('photoGrid');
  const photoCountEl = document.getElementById('photoCount');
  const photoEmptyEl = document.getElementById('photoEmpty');
  const photoWarningEl = document.getElementById('photoWarning');
  const uploadBgmBtn = document.getElementById('uploadBgmBtn');
  const uploadBeatsBtn = document.getElementById('uploadBeatsBtn');
  const resetMusicBtn = document.getElementById('resetMusicBtn');
  const bgmInput = document.getElementById('bgmInput');
  const beatsInput = document.getElementById('beatsInput');
  const musicStatusEl = document.getElementById('musicStatus');
  const musicPendingEl = document.getElementById('musicPending');
  const bgmVolumeRow = document.getElementById('bgmVolumeRow');
  const bgmVolumeSlider = document.getElementById('bgmVolumeSlider');
  const bgmVolumeValue = document.getElementById('bgmVolumeValue');
  const mediaCardEl = mediaModalEl.querySelector('.media-card');
  const startBtn = document.getElementById('startBtn');
  const startHintEl = document.getElementById('startHint');
  const introMediaStatusEl = document.getElementById('introMediaStatus');

  let photoWarningTimer = 0;
  let bgmVolumeSaveTimer = 0;

  const beatsHelp = createBeatsHelp({ toast });

  const photoDrag = createPhotoDrag({
    gridEl: photoGridEl,
    scrollerEl: mediaCardEl,
    isBlocked: () => mediaLibrary.getState().photoBusy,
    getIds: () => mediaLibrary.getPhotos().map((item) => item.id),
    onCommit: (prevIds, nextIds) => mediaLibrary.commitPhotoOrder(prevIds, nextIds),
    onCancel: () => renderPhotoGrid(),
  });

  function setPhotoWarning(text) {
    clearTimeout(photoWarningTimer);
    if (!text) {
      photoWarningEl.hidden = true;
      photoWarningEl.textContent = '';
      return;
    }
    photoWarningEl.textContent = text;
    photoWarningEl.hidden = false;
    photoWarningTimer = setTimeout(() => {
      photoWarningEl.hidden = true;
    }, 9000);
  }

  function renderPhotoGrid() {
    const photoItems = mediaLibrary.getPhotos();
    photoGridEl.textContent = '';
    photoItems.forEach((item, index) => {
      const cell = document.createElement('div');
      cell.className = 'photo-item';
      cell.dataset.id = item.id;
      cell.title = item.name;
      const img = document.createElement('img');
      img.src = item.thumbUrl;
      img.alt = item.name || '已上传照片';
      img.draggable = false;
      const order = document.createElement('span');
      order.className = 'photo-order';
      order.setAttribute('aria-hidden', 'true');
      order.textContent = String(index + 1);
      const dragHandle = document.createElement('button');
      dragHandle.type = 'button';
      dragHandle.className = 'photo-drag';
      dragHandle.title = '拖动调整出场顺序';
      dragHandle.setAttribute('aria-label', `拖动调整照片顺序，当前第 ${index + 1} 张${item.name ? `：${item.name}` : ''}`);
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'photo-del';
      del.dataset.id = item.id;
      del.setAttribute('aria-label', `删除照片 ${item.name || ''}`.trim());
      del.textContent = '×';
      cell.append(img, order, dragHandle, del);
      photoGridEl.appendChild(cell);
    });
    photoEmptyEl.hidden = photoItems.length > 0;
    updateStartState();
  }

  function updateStartState() {
    const s = mediaLibrary.getStartState();
    startBtn.disabled = s.disabled;
    startHintEl.textContent = s.hint;
    startHintEl.classList.toggle('warn', s.warn);
    introMediaStatusEl.textContent = s.introMediaStatus;
    photoCountEl.textContent = s.photoCountText;
    addPhotosBtn.disabled = s.addDisabled;
    clearPhotosBtn.disabled = s.clearDisabled;
    uploadBgmBtn.disabled = s.uploadDisabled;
    uploadBeatsBtn.disabled = s.uploadDisabled;
    resetMusicBtn.disabled = s.resetDisabled;
  }

  function bgmVolumePercent(value) {
    const maxScale = mediaLibrary.getState().limits.maxBgmVolumeScale;
    return Math.round(Math.min(maxScale, Math.max(0, value)) * 100);
  }

  function updateBgmVolumeUI() {
    const { customMusic, musicBusy, customBgmVolume } = mediaLibrary.getState();
    const pct = bgmVolumePercent(customBgmVolume);
    bgmVolumeRow.hidden = !customMusic;
    bgmVolumeSlider.disabled = !customMusic || musicBusy;
    bgmVolumeSlider.value = String(pct);
    bgmVolumeValue.textContent = `${pct}%`;
  }

  function updateMusicUI() {
    const { customMusic, pendingBgm, pendingBeats, musicBusy, builtinBeats } = mediaLibrary.getState();
    const info = customMusic ? customMusic.beats : builtinBeats;
    const total = customMusic ? customMusic.duration : audio.bgmDuration() || builtinBeats.duration_sec || 0;
    const name = customMusic ? customMusic.bgmName : '内置音乐';
    const strongCount = Array.isArray(info.strong_beats_sec) ? info.strong_beats_sec.length : 0;
    let status = `当前使用：${name} · ${total.toFixed(1)}s · BPM ${Number(info.bpm || 0).toFixed(1)} · ${info.beats_sec.length} 拍（强拍 ${strongCount}）`;
    if (customMusic) {
      status += customMusic.beatsBuiltin
        ? ' · 节拍：内置（未上传 beats.json）'
        : ` · 节拍文件：${customMusic.beatsName}`;
    }
    if (customMusic && total < 58) status += '（时长偏短，照片较多时轮次会自动加快）';
    musicStatusEl.textContent = status;

    const parts = [];
    if (pendingBgm && pendingBeats) {
      parts.push(
        musicBusy
          ? '正在校验并启用自定义音乐…'
          : '已选择 BGM 与 beats.json，但尚未启用成功；请检查提示后重新上传，或点击“恢复内置”。',
      );
    } else if (pendingBgm) {
      parts.push(`已选择 BGM「${pendingBgm.name}」（${pendingBgm.duration.toFixed(1)}s），但尚未启用成功；请重新上传或点击“恢复内置”。`);
    } else if (pendingBeats) {
      parts.push(`已选择节拍文件「${pendingBeats.name}」（${pendingBeats.preview.beats_sec.length} 拍），请再上传对应的 BGM 才能启用自定义音乐。`);
    }
    if (musicBusy && !(pendingBgm && pendingBeats)) parts.push('正在读取并校验文件…');
    musicPendingEl.hidden = parts.length === 0;
    musicPendingEl.textContent = parts.join(' ');
    updateBgmVolumeUI();
  }

  function readBgmVolumeFromSlider() {
    const pct = mediaLibrary.setBgmVolumeFromPercent(bgmVolumeSlider.value);
    if (pct === null) return;
    bgmVolumeValue.textContent = `${pct}%`;
  }

  function render() {
    renderPhotoGrid();
    updateMusicUI();
    updateStartState();
  }

  function open() {
    mediaModalEl.classList.remove('hidden');
  }

  function close() {
    beatsHelp.close();
    if (photoDrag.isDragging()) photoDrag.finish(false);
    mediaModalEl.classList.add('hidden');
  }

  openMediaBtn.addEventListener('click', open);
  replayMediaBtn.addEventListener('click', open);
  closeMediaBtn.addEventListener('click', close);
  mediaModalEl.addEventListener('click', (e) => {
    if (e.target === mediaModalEl) close();
  });

  addPhotosBtn.addEventListener('click', () => {
    if (!mediaLibrary.getState().photoBusy && !photoDrag.isDragging()) photoInput.click();
  });

  clearPhotosBtn.addEventListener('click', async () => {
    const st = mediaLibrary.getState();
    if (st.photoBusy || photoDrag.isDragging() || !st.photoCount) return;
    if (!window.confirm('确定清空全部已上传照片吗？')) return;
    await mediaLibrary.clearPhotos();
  });

  photoInput.addEventListener('change', async () => {
    const files = photoInput.files ? Array.from(photoInput.files) : [];
    photoInput.value = '';
    await mediaLibrary.addPhotos(files);
  });

  photoGridEl.addEventListener('click', (e) => {
    const btn = e.target.closest('.photo-del');
    if (btn && btn.dataset.id) mediaLibrary.deletePhotoById(btn.dataset.id);
  });

  uploadBgmBtn.addEventListener('click', () => {
    if (!mediaLibrary.getState().musicBusy) bgmInput.click();
  });

  uploadBeatsBtn.addEventListener('click', () => {
    if (!mediaLibrary.getState().musicBusy) beatsInput.click();
  });

  bgmVolumeSlider.addEventListener('input', () => {
    readBgmVolumeFromSlider();
    clearTimeout(bgmVolumeSaveTimer);
    bgmVolumeSaveTimer = setTimeout(() => {
      bgmVolumeSaveTimer = 0;
      mediaLibrary.persistBgmVolume();
    }, 160);
  });

  bgmVolumeSlider.addEventListener('change', () => {
    readBgmVolumeFromSlider();
    clearTimeout(bgmVolumeSaveTimer);
    bgmVolumeSaveTimer = 0;
    mediaLibrary.persistBgmVolume();
  });

  resetMusicBtn.addEventListener('click', () => {
    mediaLibrary.resetMusic();
  });

  bgmInput.addEventListener('change', async () => {
    const file = bgmInput.files && bgmInput.files[0];
    bgmInput.value = '';
    if (!file || mediaLibrary.getState().musicBusy) return;
    await mediaLibrary.uploadBgm(file);
  });

  beatsInput.addEventListener('change', async () => {
    const file = beatsInput.files && beatsInput.files[0];
    beatsInput.value = '';
    if (!file || mediaLibrary.getState().musicBusy) return;
    await mediaLibrary.uploadBeats(file);
  });

  return {
    render,
    open,
    close,
    setPhotoWarning,
    isOpen: () => !mediaModalEl.classList.contains('hidden'),
    isDragging: () => photoDrag.isDragging(),
    handleEscape() {
      if (mediaModalEl.classList.contains('hidden')) return false;
      if (beatsHelp.isOpen()) return beatsHelp.handleEscape();
      close();
      return true;
    },
  };
}
