export const BEATS_AI_PROMPT = `你是一名音频节拍分析助手。请分析我上传的音频，提取节拍信息，并只输出一个合法的 JSON 对象，不要输出解释文字、Markdown 代码块符号或多余字段。

输出字段：
- bpm：数字，估算的每分钟节拍数
- duration_sec：数字，音频总时长（秒）
- beats_sec：数字数组，所有主要节拍的时间点（秒），从音频开头 0 秒开始计时，严格升序，不能超过音频总时长，数量控制在 1~2000 个
- strong_beats_sec：数字数组，强拍/重拍的时间点，必须是 beats_sec 中出现过的值；无法判断时输出空数组 []

要求：
1. 时间单位统一为秒，可保留 2~3 位小数。
2. 请尽量完整地给出整段音频的拍点，不要只给前几秒；如果无法精确检测，请根据节奏和 BPM 估算等间隔拍点。
3. 输出必须能被 JSON.parse 直接解析，不要添加注释、Markdown 或额外说明。
4. 严格按以下格式输出：
{"bpm":120,"duration_sec":60,"beats_sec":[0.5,1.0,1.5,2.0],"strong_beats_sec":[0.5,2.5]}`;

export function createBeatsHelp({ toast }) {
  const btn = document.getElementById('beatsHelpBtn');
  const popover = document.getElementById('beatsHelpPopover');
  const backdrop = document.getElementById('beatsHelpBackdrop');
  const closeBtn = document.getElementById('beatsHelpCloseBtn');
  const promptTextEl = document.getElementById('beatsPromptText');
  const copyBtn = document.getElementById('copyBeatsPromptBtn');
  const copyStatusEl = document.getElementById('copyBeatsPromptStatus');
  const mediaCardEl = document.querySelector('#mediaModal .media-card');

  let beatsHelpOpen = false;
  let beatsHelpPinned = false;
  let hoverTimer = 0;
  let closeTimer = 0;
  let closedAt = -Infinity;
  let copyStatusTimer = 0;

  promptTextEl.textContent = BEATS_AI_PROMPT;

  function clearTimers() {
    clearTimeout(hoverTimer);
    clearTimeout(closeTimer);
    hoverTimer = 0;
    closeTimer = 0;
  }

  function position() {
    if (!beatsHelpOpen) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const trigger = btn.getBoundingClientRect();
    const margin = 12;
    const gap = 10;
    const spaceBelow = vh - trigger.bottom - gap - margin;
    const spaceAbove = trigger.top - gap - margin;
    const sheet = vw <= 640 || vh <= 560 || Math.max(spaceBelow, spaceAbove) < 220;
    popover.classList.toggle('sheet', sheet);
    if (sheet) {
      popover.style.left = '';
      popover.style.top = '';
      popover.style.maxHeight = '';
      return;
    }
    popover.style.maxHeight = '';
    const natural = popover.getBoundingClientRect();
    const w = natural.width || 430;
    const h = natural.height || 420;
    const placeAbove = spaceBelow < h && spaceAbove > spaceBelow;
    const maxHeight = Math.max(180, Math.min(560, Math.floor(placeAbove ? spaceAbove : spaceBelow)));
    popover.style.maxHeight = `${maxHeight}px`;
    const actual = popover.getBoundingClientRect();
    let left = trigger.left + trigger.width / 2 - (actual.width || w) / 2;
    left = Math.max(margin, Math.min(left, vw - (actual.width || w) - margin));
    let top = placeAbove ? trigger.top - gap - actual.height : trigger.bottom + gap;
    top = Math.max(margin, Math.min(top, vh - actual.height - margin));
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  }

  function open(pinned = false) {
    clearTimers();
    if (pinned) beatsHelpPinned = true;
    if (!beatsHelpOpen) {
      beatsHelpOpen = true;
      popover.hidden = false;
      btn.setAttribute('aria-expanded', 'true');
    }
    backdrop.hidden = !beatsHelpPinned;
    position();
  }

  function close() {
    clearTimers();
    if (!beatsHelpOpen && popover.hidden) return;
    beatsHelpOpen = false;
    beatsHelpPinned = false;
    closedAt = performance.now();
    popover.hidden = true;
    backdrop.hidden = true;
    popover.classList.remove('sheet');
    popover.style.left = '';
    popover.style.top = '';
    popover.style.maxHeight = '';
    btn.setAttribute('aria-expanded', 'false');
  }

  function scheduleClose() {
    if (beatsHelpPinned || !beatsHelpOpen) return;
    clearTimeout(closeTimer);
    closeTimer = setTimeout(() => {
      if (beatsHelpOpen && !beatsHelpPinned) close();
    }, 170);
  }

  async function copyPrompt() {
    let ok = false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(BEATS_AI_PROMPT);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const prevFocus = document.activeElement;
      const ta = document.createElement('textarea');
      ta.value = BEATS_AI_PROMPT;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
      document.body.appendChild(ta);
      ta.select();
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
      if (prevFocus && typeof prevFocus.focus === 'function') prevFocus.focus();
    }
    if (!ok) {
      copyStatusEl.textContent = '复制失败，请手动选中';
      toast.show('复制失败，请手动选中提示词复制', 4200);
      return;
    }
    copyBtn.textContent = '已复制';
    copyStatusEl.textContent = '提示词已复制';
    clearTimeout(copyStatusTimer);
    copyStatusTimer = setTimeout(() => {
      copyBtn.textContent = '复制提示词';
      copyStatusEl.textContent = '';
    }, 1800);
    toast.show('提示词已复制，可发给豆包等 AI 工具', 3200);
  }

  btn.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    if (performance.now() - closedAt < 350) return;
    clearTimeout(closeTimer);
    closeTimer = 0;
    if (beatsHelpOpen) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      hoverTimer = 0;
      if (!beatsHelpOpen) open(false);
    }, 120);
  });
  btn.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(hoverTimer);
    hoverTimer = 0;
    scheduleClose();
  });
  popover.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(closeTimer);
    closeTimer = 0;
  });
  popover.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    scheduleClose();
  });
  btn.addEventListener('click', () => {
    if (beatsHelpOpen && beatsHelpPinned) close();
    else open(true);
  });
  closeBtn.addEventListener('click', close);
  backdrop.addEventListener('click', close);
  copyBtn.addEventListener('click', copyPrompt);
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!beatsHelpOpen) return;
      if (e.target === backdrop) return;
      if (popover.contains(e.target) || btn.contains(e.target)) return;
      close();
    },
    true,
  );
  if (mediaCardEl) {
    mediaCardEl.addEventListener(
      'scroll',
      () => {
        if (beatsHelpOpen) position();
      },
      { passive: true },
    );
  }
  window.addEventListener('resize', () => {
    if (beatsHelpOpen) position();
  });

  return {
    open,
    close,
    position,
    isOpen: () => beatsHelpOpen,
    handleEscape() {
      if (!beatsHelpOpen) return false;
      close();
      btn.focus();
      return true;
    },
  };
}
