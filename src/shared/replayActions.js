export function createReplayActions({ replayActionsEl, replayBtn, replayMediaBtn }) {
  const setHidden = (hidden) => {
    replayActionsEl.hidden = hidden;
    replayBtn.hidden = hidden;
    replayMediaBtn.hidden = hidden;
  };
  return {
    show: () => setHidden(false),
    hide: () => setHidden(true),
  };
}
