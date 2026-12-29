import { MEDIA_LIMITS } from '../../../config/media.js';

export function formatMusicName(name) {
  if (!name) return '';
  return name.length > 18 ? `${name.slice(0, 16)}…` : name;
}

export function deriveStartState(
  {
    mediaReady,
    photoBusy,
    musicBusy,
    photoCount,
    pendingBgm,
    pendingBeats,
    customMusic,
  },
  limits = MEDIA_LIMITS,
) {
  const noPhotos = photoCount === 0;
  const hasPending = !!(pendingBgm || pendingBeats);
  const busy = photoBusy || musicBusy;
  const disabled = !mediaReady || busy || noPhotos || hasPending;

  let hint = '建议开启声音 · 自动适配横竖屏';
  let warn = false;
  if (!mediaReady) hint = '正在读取本地照片与音乐…';
  else if (photoBusy) hint = '正在处理照片，请稍候…';
  else if (musicBusy) hint = '正在校验音乐文件，请稍候…';
  else if (noPhotos) {
    hint = '请先上传至少 1 张照片（点下方“照片与音乐设置”）';
    warn = true;
  } else if (pendingBgm && !pendingBeats) {
    hint = 'BGM 尚未启用成功，请在“照片与音乐设置”中重试或恢复内置';
    warn = true;
  } else if (pendingBeats && !pendingBgm) {
    hint = '已选择 beats.json，请再上传对应的 BGM 后才能开始';
    warn = true;
  } else if (hasPending) {
    hint = '自定义音乐尚未启用成功，请在“照片与音乐设置”中重试或恢复内置';
    warn = true;
  }

  const musicLabel = customMusic
    ? `自定义（${formatMusicName(customMusic.bgmName)}）`
    : '内置';
  return {
    disabled,
    hint,
    warn,
    introMediaStatus: `照片 ${photoCount}/${limits.maxPhotos} · 音乐：${musicLabel}`,
    photoCountText: `${photoCount}/${limits.maxPhotos}`,
    addDisabled: photoBusy,
    clearDisabled: photoBusy || noPhotos,
    uploadDisabled: musicBusy,
    resetDisabled: musicBusy || (!customMusic && !pendingBgm && !pendingBeats),
  };
}

// 点击开始/重播前的就绪检查；返回纯数据，由界面层决定是否切回首页/打开设置弹窗
export function evaluateShowReadiness(
  { mediaReady, photoBusy, musicBusy, photoCount, pendingBgm, pendingBeats },
  { returnToIntro = false } = {},
) {
  if (!mediaReady || photoBusy || musicBusy) {
    return { ok: false, code: 'processing', toast: '本地照片或音乐还在处理中，请稍候', ms: 3200 };
  }
  if (photoCount === 0) {
    return { ok: false, code: 'no-photos', toast: '请先上传至少 1 张照片', ms: 3600, goIntro: returnToIntro };
  }
  if (pendingBgm || pendingBeats) {
    return {
      ok: false,
      code: 'pending',
      toast:
        pendingBeats && !pendingBgm
          ? '请先补传对应的 BGM，或恢复内置音乐'
          : '自定义音乐尚未启用成功，请重新上传或恢复内置音乐',
      ms: 4600,
      goIntro: returnToIntro,
      openMedia: true,
    };
  }
  return { ok: true };
}
