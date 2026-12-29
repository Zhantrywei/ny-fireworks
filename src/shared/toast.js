export function createToast({ toastEl, replayActionsEl, mediaModalEl }) {
  let timer = 0;

  function show(text, ms = 4500) {
    toastEl.textContent = text;
    if (!replayActionsEl.hidden && mediaModalEl.classList.contains('hidden')) {
      const stackTop = replayActionsEl.getBoundingClientRect().top;
      toastEl.style.setProperty('--toast-bottom', `${Math.max(96, Math.round(window.innerHeight - stackTop + 12))}px`);
    } else {
      toastEl.style.removeProperty('--toast-bottom');
    }
    toastEl.classList.add('show');
    clearTimeout(timer);
    timer = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  return { show };
}
