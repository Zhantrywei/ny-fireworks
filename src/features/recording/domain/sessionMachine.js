export const RECORDING_STATUS = Object.freeze({
  IDLE: 'idle',
  PREPARING: 'preparing',
  RECORDING: 'recording',
});

export function createInitialRecordingState() {
  return {
    status: RECORDING_STATUS.IDLE,
    selection: null,
    meta: null,
    hintActive: false,
    setupInterrupted: false,
    pendingInterruptToast: false,
  };
}

export const initialRecordingState = createInitialRecordingState();

// 录屏会话状态机：准备中 → 录制中 → 结束；隐藏页面或准备中被中断时回退到 idle 并记录提示标记
export function reduceRecording(state, event) {
  if (!event || !event.type) return state;
  switch (event.type) {
    case 'CONFIRM':
      if (state.status !== RECORDING_STATUS.IDLE) return state;
      return {
        ...state,
        status: RECORDING_STATUS.PREPARING,
        selection: event.selection ? { ...event.selection } : null,
        meta: null,
        hintActive: false,
        setupInterrupted: false,
        pendingInterruptToast: false,
      };
    case 'PREPARED':
      if (state.status !== RECORDING_STATUS.PREPARING) return state;
      return {
        ...state,
        status: RECORDING_STATUS.RECORDING,
        meta: event.meta ? { ...event.meta } : null,
        hintActive: !!event.hintActive,
        setupInterrupted: false,
      };
    case 'PREPARE_FAILED':
      if (state.status !== RECORDING_STATUS.PREPARING) return state;
      return {
        ...state,
        status: RECORDING_STATUS.IDLE,
        meta: null,
        hintActive: false,
        setupInterrupted: false,
      };
    case 'PREPARE_ABORTED':
      if (state.status === RECORDING_STATUS.IDLE && !state.setupInterrupted) return state;
      return {
        ...state,
        status: RECORDING_STATUS.IDLE,
        meta: null,
        hintActive: false,
        setupInterrupted: false,
      };
    case 'HINT_ENDED':
      if (state.status !== RECORDING_STATUS.RECORDING || !state.hintActive) return state;
      return { ...state, hintActive: false };
    case 'PAGE_HIDDEN':
      if (state.status === RECORDING_STATUS.PREPARING) {
        return {
          ...state,
          status: RECORDING_STATUS.IDLE,
          meta: null,
          hintActive: false,
          setupInterrupted: true,
          pendingInterruptToast: true,
        };
      }
      if (state.status === RECORDING_STATUS.RECORDING) {
        return {
          ...state,
          status: RECORDING_STATUS.IDLE,
          meta: null,
          hintActive: false,
          pendingInterruptToast: true,
        };
      }
      return state;
    case 'RECORDER_FINISHED':
      if (
        state.status === RECORDING_STATUS.IDLE &&
        !state.meta &&
        !state.hintActive &&
        !state.setupInterrupted
      ) {
        return state;
      }
      return {
        ...state,
        status: RECORDING_STATUS.IDLE,
        meta: null,
        hintActive: false,
        setupInterrupted: false,
      };
    case 'CONSUME_INTERRUPT_TOAST':
      if (!state.pendingInterruptToast) return state;
      return { ...state, pendingInterruptToast: false };
    default:
      return state;
  }
}

export function isRecordingActive(state) {
  return state.status !== RECORDING_STATUS.IDLE;
}

export function isPreparingRecording(state) {
  return state.status === RECORDING_STATUS.PREPARING;
}

export function isRecordingSession(state) {
  return state.status === RECORDING_STATUS.RECORDING;
}
