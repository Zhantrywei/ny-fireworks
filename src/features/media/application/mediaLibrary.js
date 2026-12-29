import { MEDIA_LIMITS } from '../../../config/media.js';
import { parseBeatsJson } from '../domain/beatsParser.js';
import { mediaErrorMessage } from '../domain/mediaErrors.js';
import {
  validateBgmFile,
  validateBeatsFile,
  validateDecodedBgm,
  clampVolumePercent,
} from '../domain/bgmRules.js';
import { applyPhotoOrder, reorderPhotoItems } from '../domain/photoRules.js';
import { deriveStartState, evaluateShowReadiness } from '../domain/startState.js';

const BUILTIN_BEATS_ENTRY = { name: '内置节拍', builtin: true };
const noop = () => {};

function defaultObjectUrls() {
  return {
    create: (blob) => URL.createObjectURL(blob),
    revoke: (url) => URL.revokeObjectURL(url),
  };
}

export function createMediaLibrary({
  repository,
  photoProcessor,
  audio,
  audioReady = Promise.resolve(),
  notify = noop,
  setPhotoWarning = noop,
  onChange = noop,
  objectUrls = defaultObjectUrls(),
  isPhotoDragActive = () => false,
  builtinBeats,
  limits = MEDIA_LIMITS,
} = {}) {
  const photoItems = [];
  let photoBusy = false;
  let musicBusy = false;
  let mediaReady = false;
  let customMusic = null; // { bgmName, beatsName, beatsBuiltin, size, duration, beats, blob, buffer }
  let customBgmVolume = 1; // 自定义 BGM 音量倍数：1 = 100%，最高 limits.maxBgmVolumeScale
  let bgmVolumeSaveToken = 0;
  let pendingBgm = null; // { name, size, blob, duration, buffer }
  let pendingBeats = null; // { name, text, preview }
  let activeBeats = builtinBeats;

  const emit = () => onChange();

  function makePhotoItem(record) {
    return {
      ...record,
      url: objectUrls.create(record.blob),
      thumbUrl: objectUrls.create(record.thumb),
    };
  }

  function disposePhotoItem(item) {
    if (!item) return;
    item._preload = null;
    try {
      objectUrls.revoke(item.url);
      objectUrls.revoke(item.thumbUrl);
    } catch {
      /* ignore */
    }
  }

  function photoOrderIds() {
    return photoItems.map((item) => item.id);
  }

  function persistCurrentPhotoOrder() {
    const ids = photoOrderIds();
    return ids.length ? repository.savePhotoOrder(ids) : repository.clearPhotoOrder();
  }

  function replacePhotoItems(next) {
    photoItems.length = 0;
    photoItems.push(...next);
  }

  function builtinBeatsForDuration(duration) {
    return parseBeatsJson(JSON.stringify(builtinBeats), duration);
  }

  async function activateCustomMusic(bgm, beatsEntry, beats, toastText = '') {
    const beatsBuiltin = !!(beatsEntry && beatsEntry.builtin);
    const record = {
      bgmName: bgm.name,
      beatsName: beatsEntry ? beatsEntry.name : BUILTIN_BEATS_ENTRY.name,
      beatsBuiltin,
      size: bgm.size,
      duration: bgm.duration,
      beats,
      bgmBlob: bgm.blob,
    };
    await repository.saveCustomMusic(record);
    audio.setCustomBgmVolume(customBgmVolume);
    audio.setBgmBuffer(bgm.buffer);
    activeBeats = beats;
    customMusic = {
      bgmName: record.bgmName,
      beatsName: record.beatsName,
      beatsBuiltin,
      size: record.size,
      duration: record.duration,
      beats,
      blob: bgm.blob,
      buffer: bgm.buffer,
    };
    pendingBgm = null;
    pendingBeats = null;
    if (toastText) notify(toastText, 5200);
    else if (beatsBuiltin) {
      notify(`已启用自定义 BGM（${bgm.name}），节拍暂用内置，可再上传 beats.json 精确对齐`, 4800);
    } else notify(`已启用自定义 BGM（${bgm.name}）`, 3400);
  }

  async function init() {
    try {
      const photos = await repository.loadPhotos();
      let savedOrder = null;
      try {
        savedOrder = await repository.loadPhotoOrder();
      } catch (err) {
        console.warn(err);
      }
      for (const record of applyPhotoOrder(photos, savedOrder)) photoItems.push(makePhotoItem(record));
    } catch (err) {
      console.warn(err);
      notify(`读取本地照片失败：${mediaErrorMessage(err)}`, 5200);
    }
    emit();

    try {
      await audioReady;
      let savedVolume = 1;
      try {
        savedVolume = await repository.loadBgmVolume();
      } catch (err) {
        console.warn(err);
      }
      customBgmVolume = savedVolume;
      audio.setCustomBgmVolume(customBgmVolume);
      let saved = null;
      try {
        saved = await repository.loadCustomMusic();
      } catch (err) {
        console.warn(err);
      }
      if (saved) {
        try {
          const buffer = await audio.decodeAudioBlob(saved.bgmBlob);
          const beats = parseBeatsJson(
            JSON.stringify({
              bpm: saved.beats.bpm,
              beats_sec: saved.beats.beats_sec,
              strong_beats_sec: saved.beats.strong_beats_sec,
            }),
            buffer.duration,
          );
          audio.setBgmBuffer(buffer);
          activeBeats = beats;
          const beatsBuiltin = saved.beatsBuiltin === true;
          customMusic = {
            bgmName: saved.bgmName || '自定义音乐',
            beatsName: saved.beatsName || (beatsBuiltin ? BUILTIN_BEATS_ENTRY.name : 'beats.json'),
            beatsBuiltin,
            size: saved.size || saved.bgmBlob.size,
            duration: buffer.duration,
            beats,
            blob: saved.bgmBlob,
            buffer,
          };
        } catch (err) {
          console.warn(err);
          try {
            await repository.clearCustomMusic();
          } catch {
            /* ignore */
          }
          audio.useBuiltinBgm();
          activeBeats = builtinBeats;
          customMusic = null;
          notify('已保存的自定义音乐无法解码，已恢复内置音乐', 4800);
        }
      } else {
        audio.useBuiltinBgm();
        activeBeats = builtinBeats;
      }
    } catch (err) {
      console.warn(err);
    }
    mediaReady = true;
    emit();
  }

  async function addPhotos(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length || photoBusy || isPhotoDragActive()) return;
    const remaining = limits.maxPhotos - photoItems.length;
    if (remaining <= 0) {
      const msg = `最多上传 ${limits.maxPhotos} 张照片`;
      setPhotoWarning(msg);
      notify(msg, 3600);
      return;
    }
    const warnings = [];
    if (files.length > remaining) warnings.push(`最多 ${limits.maxPhotos} 张，已忽略多出的 ${files.length - remaining} 张`);
    const toProcess = files.slice(0, remaining);
    photoBusy = true;
    setPhotoWarning('');
    emit();
    let added = 0;
    for (const file of toProcess) {
      try {
        const record = await photoProcessor.processPhotoFile(file);
        await repository.savePhoto(record);
        photoItems.push(makePhotoItem(record));
        added++;
        emit();
      } catch (err) {
        warnings.push(`${file.name || '图片'}：${mediaErrorMessage(err)}`);
      }
    }
    if (added > 0) {
      try {
        await persistCurrentPhotoOrder();
      } catch (err) {
        console.warn(err);
      }
    }
    photoBusy = false;
    emit();
    if (warnings.length) {
      setPhotoWarning(warnings.join('；'));
      notify(warnings[0], 5600);
    } else if (added > 0) {
      notify(`已添加 ${added} 张照片`, 2400);
    }
  }

  async function deletePhotoById(id) {
    if (photoBusy || isPhotoDragActive()) return;
    const idx = photoItems.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const item = photoItems[idx];
    photoBusy = true;
    emit();
    try {
      await repository.deletePhoto(id);
      photoItems.splice(idx, 1);
      disposePhotoItem(item);
      try {
        await persistCurrentPhotoOrder();
      } catch (err) {
        console.warn(err);
      }
    } catch (err) {
      notify(`删除照片失败：${mediaErrorMessage(err)}`, 4200);
    } finally {
      photoBusy = false;
      emit();
    }
  }

  async function clearPhotos() {
    if (photoBusy || isPhotoDragActive() || !photoItems.length) return;
    photoBusy = true;
    emit();
    try {
      await repository.clearPhotos();
      try {
        await repository.clearPhotoOrder();
      } catch (err) {
        console.warn(err);
      }
      for (const item of photoItems) disposePhotoItem(item);
      photoItems.length = 0;
      setPhotoWarning('');
      notify('已清空照片', 2200);
    } catch (err) {
      notify(`清空照片失败：${mediaErrorMessage(err)}`, 4200);
    } finally {
      photoBusy = false;
      emit();
    }
  }

  async function commitPhotoOrder(prevIds, nextIds) {
    replacePhotoItems(reorderPhotoItems(photoItems, nextIds));
    photoBusy = true;
    emit();
    try {
      await repository.savePhotoOrder(nextIds);
    } catch (err) {
      replacePhotoItems(reorderPhotoItems(photoItems, prevIds));
      notify(`保存照片顺序失败：${mediaErrorMessage(err)}`, 4800);
    } finally {
      photoBusy = false;
      emit();
    }
  }

  function setBgmVolumeFromPercent(pct) {
    const clampedPct = clampVolumePercent(pct, limits.maxBgmVolumeScale);
    if (clampedPct === null) return null;
    customBgmVolume = clampedPct / 100;
    audio.setCustomBgmVolume(customBgmVolume);
    return clampedPct;
  }

  async function persistBgmVolume() {
    const token = ++bgmVolumeSaveToken;
    try {
      await repository.saveBgmVolume(customBgmVolume);
    } catch (err) {
      if (token === bgmVolumeSaveToken) {
        notify(`音量已调整，但保存到本地失败：${mediaErrorMessage(err)}`, 4800);
      }
    }
  }

  async function resetMusic() {
    if (musicBusy) return;
    musicBusy = true;
    pendingBgm = null;
    pendingBeats = null;
    audio.useBuiltinBgm();
    activeBeats = builtinBeats;
    customMusic = null;
    emit();
    let failed = null;
    try {
      await repository.clearCustomMusic();
    } catch (err) {
      failed = err;
    }
    musicBusy = false;
    emit();
    if (failed) notify(`已切回内置音乐，但清除本地自定义音乐失败：${mediaErrorMessage(failed)}`, 5200);
    else notify('已恢复内置音乐', 2600);
  }

  async function uploadBgm(file) {
    if (!file || musicBusy) return;
    musicBusy = true;
    emit();
    try {
      validateBgmFile(file, limits);
      const buffer = await audio.decodeAudioBlob(file);
      validateDecodedBgm(buffer, limits);
      pendingBgm = { name: file.name || '自定义音乐', size: file.size, blob: file, duration: buffer.duration, buffer };
      if (pendingBeats) {
        let beats = null;
        let beatsError = null;
        try {
          beats = parseBeatsJson(pendingBeats.text, pendingBgm.duration);
        } catch (err) {
          beatsError = err;
          pendingBeats = null;
        }
        if (beats) {
          await activateCustomMusic(pendingBgm, pendingBeats, beats);
        } else {
          await activateCustomMusic(
            pendingBgm,
            BUILTIN_BEATS_ENTRY,
            builtinBeatsForDuration(pendingBgm.duration),
            `${mediaErrorMessage(beatsError)}；已改用内置节拍启用 BGM`,
          );
        }
      } else {
        await activateCustomMusic(pendingBgm, BUILTIN_BEATS_ENTRY, builtinBeatsForDuration(pendingBgm.duration));
      }
    } catch (err) {
      notify(mediaErrorMessage(err), 5600);
    } finally {
      musicBusy = false;
      emit();
    }
  }

  async function uploadBeats(file) {
    if (!file || musicBusy) return;
    musicBusy = true;
    emit();
    try {
      validateBeatsFile(file);
      const text = await file.text();
      const preview = parseBeatsJson(text);
      const entry = { name: file.name || 'beats.json', text, preview };
      if (pendingBgm) {
        let beats = null;
        try {
          beats = parseBeatsJson(text, pendingBgm.duration);
        } catch (err) {
          pendingBeats = null;
          throw err;
        }
        pendingBeats = entry;
        await activateCustomMusic(pendingBgm, entry, beats);
      } else if (customMusic) {
        const beats = parseBeatsJson(text, customMusic.duration);
        const bgm = {
          name: customMusic.bgmName,
          size: customMusic.size,
          blob: customMusic.blob,
          duration: customMusic.duration,
          buffer: customMusic.buffer,
        };
        await activateCustomMusic(bgm, entry, beats, `已按 beats.json 更新节拍（${entry.name}）`);
      } else {
        pendingBeats = entry;
        notify(`已选择 beats.json（${preview.beats_sec.length} 拍），请再上传对应的 BGM 才能启用`, 4400);
      }
    } catch (err) {
      notify(mediaErrorMessage(err), 5600);
    } finally {
      musicBusy = false;
      emit();
    }
  }

  function getStartInput() {
    return {
      mediaReady,
      photoBusy,
      musicBusy,
      photoCount: photoItems.length,
      pendingBgm,
      pendingBeats,
      customMusic,
    };
  }

  function getState() {
    return {
      photoItems,
      photoCount: photoItems.length,
      photoBusy,
      musicBusy,
      mediaReady,
      customMusic,
      customBgmVolume,
      pendingBgm,
      pendingBeats,
      activeBeats,
      builtinBeats,
      limits,
    };
  }

  return {
    init,
    addPhotos,
    deletePhotoById,
    clearPhotos,
    commitPhotoOrder,
    uploadBgm,
    uploadBeats,
    resetMusic,
    setBgmVolumeFromPercent,
    persistBgmVolume,
    getState,
    getPhotos: () => photoItems,
    getActiveBeats: () => activeBeats,
    getCustomMusic: () => customMusic,
    getStartState: (limitConfig = limits) => deriveStartState(getStartInput(), limitConfig),
    checkShowReady: (options = {}) => evaluateShowReadiness(getStartInput(), options),
    builtinBeatsForDuration,
    disposePhotoItem,
  };
}
