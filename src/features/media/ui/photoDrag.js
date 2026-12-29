const PHOTO_DRAG_THRESHOLD = 5;
const PHOTO_DRAG_EDGE = 46;
const PHOTO_DRAG_MAX_SPEED = 16;

export function createPhotoDrag({ gridEl, scrollerEl, isBlocked, getIds, onCommit, onCancel }) {
  let photoDrag = null;

  function updatePosition(drag) {
    const siblings = Array.from(gridEl.children).filter((el) => el !== drag.el);
    let beforeEl = null;
    for (const cell of siblings) {
      const r = cell.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const inRow = drag.lastY >= r.top && drag.lastY <= r.bottom;
      if (inRow ? drag.lastX < cx : drag.lastY < cy) {
        beforeEl = cell;
        break;
      }
    }
    if (drag.el.nextElementSibling !== beforeEl) gridEl.insertBefore(drag.el, beforeEl);
  }

  function dragFrame() {
    const drag = photoDrag;
    if (!drag || !drag.active) return;
    const scroller = drag.scroller || scrollerEl;
    if (scroller) {
      const r = scroller.getBoundingClientRect();
      const edge = Math.min(PHOTO_DRAG_EDGE, Math.max(24, r.height * 0.16));
      let velocity = 0;
      if (drag.lastY < r.top + edge) velocity = -((r.top + edge - drag.lastY) / edge);
      else if (drag.lastY > r.bottom - edge) velocity = (drag.lastY - (r.bottom - edge)) / edge;
      if (velocity) {
        const delta = Math.sign(velocity) * Math.max(2, Math.min(1, Math.abs(velocity)) * PHOTO_DRAG_MAX_SPEED);
        const before = scroller.scrollTop;
        scroller.scrollTop = before + delta;
        if (scroller.scrollTop !== before) updatePosition(drag);
      }
    }
    drag.raf = requestAnimationFrame(dragFrame);
  }

  function startDrag(drag) {
    drag.active = true;
    drag.prevIds = getIds();
    drag.scroller = scrollerEl;
    drag.el.classList.add('dragging');
    gridEl.classList.add('is-dragging');
    document.body.classList.add('photo-dragging');
    updatePosition(drag);
    drag.raf = requestAnimationFrame(dragFrame);
  }

  function finishDrag(commit) {
    const drag = photoDrag;
    if (!drag) return;
    photoDrag = null;
    cancelAnimationFrame(drag.raf);
    drag.el.classList.remove('dragging');
    gridEl.classList.remove('is-dragging');
    document.body.classList.remove('photo-dragging');
    try {
      if (drag.el.hasPointerCapture(drag.pointerId)) drag.el.releasePointerCapture(drag.pointerId);
    } catch {
      /* ignore */
    }
    if (!drag.active) return;
    const nextIds = Array.from(gridEl.children, (el) => el.dataset.id).filter(Boolean);
    const prevIds = drag.prevIds || getIds();
    if (!commit || nextIds.length !== getIds().length) {
      if (onCancel) onCancel();
      return;
    }
    if (nextIds.every((id, index) => id === prevIds[index])) return;
    onCommit(prevIds, nextIds);
  }

  function onPointerDown(e) {
    if (e.isPrimary === false || e.button !== 0 || isBlocked() || photoDrag) return;
    const cell = e.target.closest('.photo-item');
    if (!cell || cell.parentElement !== gridEl) return;
    if (e.target.closest('.photo-del')) return;
    const onHandle = !!e.target.closest('.photo-drag');
    if (e.pointerType !== 'mouse' && !onHandle) return;
    e.preventDefault();
    photoDrag = {
      pointerId: e.pointerId,
      el: cell,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      active: false,
      prevIds: null,
      scroller: scrollerEl,
      raf: 0,
    };
    try {
      cell.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
  }

  function onPointerMove(e) {
    const drag = photoDrag;
    if (!drag || e.pointerId !== drag.pointerId) return;
    drag.lastX = e.clientX;
    drag.lastY = e.clientY;
    if (!drag.active) {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < PHOTO_DRAG_THRESHOLD) return;
      startDrag(drag);
    }
    if (e.cancelable) e.preventDefault();
    updatePosition(drag);
  }

  function onPointerUp(e) {
    if (!photoDrag || e.pointerId !== photoDrag.pointerId) return;
    finishDrag(true);
  }

  function onPointerCancel(e) {
    if (!photoDrag || e.pointerId !== photoDrag.pointerId) return;
    finishDrag(false);
  }

  gridEl.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove, { passive: false });
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerCancel);
  window.addEventListener('blur', () => {
    if (photoDrag) finishDrag(false);
  });

  return {
    finish: finishDrag,
    cancel: () => finishDrag(false),
    isDragging: () => !!photoDrag,
  };
}
