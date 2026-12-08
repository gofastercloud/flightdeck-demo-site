'use strict';

const DEFAULT_DURATIONS = Object.freeze({
  focus: 25 * 60,
  shortBreak: 5 * 60,
  longBreak: 15 * 60,
});

const LONG_BREAK_INTERVAL = 4;
const VALID_MODES = Object.freeze(['focus', 'shortBreak', 'longBreak']);

const MODE_LABELS = Object.freeze({
  focus: 'Focus',
  shortBreak: 'Short Break',
  longBreak: 'Long Break',
});

/**
 * Formats a duration in seconds as MM:SS, clamping invalid or negative inputs to 00:00.
 * @param {number} totalSeconds
 * @returns {string}
 */
function formatTime(totalSeconds) {
  const safeSeconds =
    typeof totalSeconds === 'number' && Number.isFinite(totalSeconds) && totalSeconds > 0
      ? Math.floor(totalSeconds)
      : 0;
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Creates a validated, immutable-style initial Pomodoro state.
 * @param {object} [options]
 * @param {Partial<Record<'focus'|'shortBreak'|'longBreak', number>>} [options.durations]
 * @param {number} [options.longBreakInterval]
 * @param {'focus'|'shortBreak'|'longBreak'} [options.mode]
 */
function createPomodoroState(options = {}) {
  const {
    durations: customDurations = {},
    longBreakInterval = LONG_BREAK_INTERVAL,
    mode = 'focus',
  } = options;

  if (!Number.isInteger(longBreakInterval) || longBreakInterval <= 0) {
    throw new RangeError('longBreakInterval must be a positive integer');
  }

  const durations = { ...DEFAULT_DURATIONS, ...customDurations };
  for (const key of VALID_MODES) {
    const value = durations[key];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new RangeError(`Duration for mode "${key}" must be a positive finite number`);
    }
  }

  if (!VALID_MODES.includes(mode)) {
    throw new RangeError(`Unknown mode "${mode}"`);
  }

  const frozenDurations = Object.freeze({
    focus: durations.focus,
    shortBreak: durations.shortBreak,
    longBreak: durations.longBreak,
  });

  const initialDuration = frozenDurations[mode];
  return {
    mode,
    remainingSeconds: initialDuration,
    totalSeconds: initialDuration,
    isRunning: false,
    completedFocusSessions: 0,
    durations: frozenDurations,
    longBreakInterval,
  };
}

/**
 * Starts the timer, resetting remaining seconds if the current session is already at 0.
 * @param {ReturnType<typeof createPomodoroState>} state
 */
function startTimer(state) {
  const modeDuration = state.durations[state.mode];
  const needsReset = state.remainingSeconds <= 0;
  return {
    ...state,
    isRunning: true,
    remainingSeconds: needsReset ? modeDuration : state.remainingSeconds,
    totalSeconds: needsReset ? modeDuration : state.totalSeconds,
  };
}

/**
 * Pauses the timer.
 * @param {ReturnType<typeof createPomodoroState>} state
 */
function pauseTimer(state) {
  return {
    ...state,
    isRunning: false,
  };
}

/**
 * Toggles the timer between running and paused.
 * @param {ReturnType<typeof createPomodoroState>} state
 */
function toggleTimer(state) {
  return state.isRunning ? pauseTimer(state) : startTimer(state);
}

/**
 * Resets the current mode back to its full configured duration and stops the timer.
 * @param {ReturnType<typeof createPomodoroState>} state
 */
function resetTimer(state) {
  const modeDuration = state.durations[state.mode];
  return {
    ...state,
    isRunning: false,
    remainingSeconds: modeDuration,
    totalSeconds: modeDuration,
  };
}

/**
 * Switches to the requested mode, stops the timer, and loads that mode's full duration.
 * @param {ReturnType<typeof createPomodoroState>} state
 * @param {'focus'|'shortBreak'|'longBreak'} mode
 */
function setMode(state, mode) {
  if (!Object.prototype.hasOwnProperty.call(state.durations, mode)) {
    throw new RangeError(`Unknown mode "${mode}"`);
  }
  const modeDuration = state.durations[mode];
  return {
    ...state,
    mode,
    isRunning: false,
    remainingSeconds: modeDuration,
    totalSeconds: modeDuration,
  };
}

/**
 * Determines the next mode following a completed or skipped session.
 * @param {'focus'|'shortBreak'|'longBreak'} mode
 * @param {number} completedFocusSessions
 * @param {number} [longBreakInterval]
 * @returns {'focus'|'shortBreak'|'longBreak'}
 */
function getNextMode(mode, completedFocusSessions, longBreakInterval = LONG_BREAK_INTERVAL) {
  if (mode === 'focus') {
    if (completedFocusSessions > 0 && completedFocusSessions % longBreakInterval === 0) {
      return 'longBreak';
    }
    return 'shortBreak';
  }
  return 'focus';
}

/**
 * Advances to the next mode in the Pomodoro cycle, optionally recording a completed focus session.
 * @param {ReturnType<typeof createPomodoroState>} state
 * @param {{ countFocusCompletion?: boolean }} [options]
 */
function advanceMode(state, options = {}) {
  const { countFocusCompletion = false } = options;
  const shouldIncrement = state.mode === 'focus' && countFocusCompletion;
  const nextCompleted = shouldIncrement
    ? state.completedFocusSessions + 1
    : state.completedFocusSessions;
  const nextMode = getNextMode(state.mode, nextCompleted, state.longBreakInterval);
  const nextDuration = state.durations[nextMode];

  return {
    ...state,
    mode: nextMode,
    isRunning: false,
    remainingSeconds: nextDuration,
    totalSeconds: nextDuration,
    completedFocusSessions: nextCompleted,
  };
}

/**
 * Advances the timer by one second when running, transitioning modes upon completion.
 * @param {ReturnType<typeof createPomodoroState>} state
 */
function tickTimer(state) {
  if (!state.isRunning) {
    return { state, completed: false, completedMode: null };
  }

  const nextRemaining = state.remainingSeconds - 1;
  if (nextRemaining <= 0) {
    const nextState = advanceMode(state, {
      countFocusCompletion: state.mode === 'focus',
    });
    return {
      state: nextState,
      completed: true,
      completedMode: state.mode,
    };
  }

  return {
    state: {
      ...state,
      remainingSeconds: nextRemaining,
    },
    completed: false,
    completedMode: null,
  };
}

/**
 * Computes elapsed progress for the current session clamped between 0 and 1.
 * @param {ReturnType<typeof createPomodoroState>} state
 * @returns {number}
 */
function getProgress(state) {
  if (state.totalSeconds <= 0) {
    return 0;
  }
  const raw = (state.totalSeconds - state.remainingSeconds) / state.totalSeconds;
  return Math.min(1, Math.max(0, raw));
}

if (typeof document !== 'undefined') {
  /**
   * Plays a gentle Web Audio chime when a session completes.
   */
  const playCompletionTone = () => {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) {
        return;
      }
      const ctx = new AudioCtx();
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(660, ctx.currentTime);
      oscillator.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.18);

      gain.gain.setValueAtTime(0.001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.45);

      oscillator.connect(gain);
      gain.connect(ctx.destination);
      oscillator.start();
      oscillator.stop(ctx.currentTime + 0.46);
      oscillator.onended = () => {
        if (typeof ctx.close === 'function') {
          ctx.close().catch(() => {});
        }
      };
    } catch {
      // Audio playback may be blocked by browser autoplay policies; ignore gracefully.
    }
  };

  const initPomodoroApp = () => {
    const timerDisplay = document.getElementById('timer-display');
    const modeSubtitle = document.getElementById('mode-subtitle');
    const toggleBtn = document.getElementById('toggle-btn');
    const resetBtn = document.getElementById('reset-btn');
    const skipBtn = document.getElementById('skip-btn');
    const ringProgress = document.getElementById('ring-progress');
    const cycleDots = document.getElementById('cycle-dots');
    const completedCount = document.getElementById('completed-count');
    const statusAnnouncement = document.getElementById('status-announcement');
    const modeTabs = Array.from(document.querySelectorAll('[role="tab"][data-mode]'));

    if (!timerDisplay || !toggleBtn || !resetBtn || !skipBtn) {
      return;
    }

    const radius = ringProgress ? Number(ringProgress.getAttribute('r')) || 108 : 108;
    const circumference = 2 * Math.PI * radius;
    if (ringProgress) {
      ringProgress.style.strokeDasharray = `${circumference}`;
      ringProgress.style.strokeDashoffset = `${circumference}`;
    }

    let state = createPomodoroState();
    let intervalId = null;

    const clearTickInterval = () => {
      if (intervalId !== null) {
        clearInterval(intervalId);
        intervalId = null;
      }
    };

    const announce = (message) => {
      if (statusAnnouncement) {
        statusAnnouncement.textContent = message;
      }
    };

    const renderCycleDots = () => {
      if (!cycleDots) {
        return;
      }
      const dots = Array.from(cycleDots.children);
      const cycleProgress =
        state.completedFocusSessions === 0
          ? 0
          : state.completedFocusSessions % state.longBreakInterval ||
            (state.mode === 'longBreak' ? state.longBreakInterval : 0);

      dots.forEach((dot, index) => {
        const isFilled = index < cycleProgress;
        dot.classList.toggle('is-complete', isFilled);
        dot.setAttribute('aria-hidden', 'true');
      });
    };

    const render = () => {
      const formatted = formatTime(state.remainingSeconds);
      const label = MODE_LABELS[state.mode];

      timerDisplay.textContent = formatted;
      timerDisplay.setAttribute('datetime', `PT${Math.max(0, state.remainingSeconds)}S`);
      if (modeSubtitle) {
        modeSubtitle.textContent = state.isRunning ? `${label} — Running` : label;
      }

      toggleBtn.textContent = state.isRunning ? 'Pause' : 'Start';
      toggleBtn.setAttribute('aria-pressed', String(state.isRunning));

      document.body.dataset.mode = state.mode;
      document.title = `${formatted} — ${label} | Pomodoro`;

      modeTabs.forEach((tab) => {
        const isActive = tab.dataset.mode === state.mode;
        tab.setAttribute('aria-selected', String(isActive));
        tab.classList.toggle('is-active', isActive);
      });

      if (ringProgress) {
        const progress = getProgress(state);
        ringProgress.style.strokeDashoffset = `${circumference * (1 - progress)}`;
      }

      if (completedCount) {
        const count = state.completedFocusSessions;
        completedCount.textContent = `${count} ${count === 1 ? 'session' : 'sessions'} completed`;
      }

      renderCycleDots();
    };

    const syncInterval = () => {
      if (state.isRunning && intervalId === null) {
        intervalId = setInterval(() => {
          const result = tickTimer(state);
          state = result.state;
          if (result.completed) {
            clearTickInterval();
            const finishedLabel = MODE_LABELS[result.completedMode];
            const nextLabel = MODE_LABELS[state.mode];
            announce(`${finishedLabel} complete. Ready for ${nextLabel}.`);
            playCompletionTone();
          }
          render();
        }, 1000);
      } else if (!state.isRunning) {
        clearTickInterval();
      }
    };

    const handleToggle = () => {
      state = toggleTimer(state);
      syncInterval();
      render();
    };

    const handleReset = () => {
      state = resetTimer(state);
      syncInterval();
      announce(`${MODE_LABELS[state.mode]} timer reset.`);
      render();
    };

    const handleSkip = () => {
      state = advanceMode(state, { countFocusCompletion: false });
      syncInterval();
      announce(`Skipped to ${MODE_LABELS[state.mode]}.`);
      render();
    };

    const handleSelectMode = (mode) => {
      if (state.mode === mode && !state.isRunning) {
        return;
      }
      state = setMode(state, mode);
      syncInterval();
      announce(`Switched to ${MODE_LABELS[mode]}.`);
      render();
    };

    toggleBtn.addEventListener('click', handleToggle);
    resetBtn.addEventListener('click', handleReset);
    skipBtn.addEventListener('click', handleSkip);

    modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const { mode } = tab.dataset;
        if (mode) {
          handleSelectMode(mode);
        }
      });
    });

    document.addEventListener('keydown', (event) => {
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.code === 'Space') {
        event.preventDefault();
        handleToggle();
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        handleReset();
      } else if (event.key === '1') {
        event.preventDefault();
        handleSelectMode('focus');
      } else if (event.key === '2') {
        event.preventDefault();
        handleSelectMode('shortBreak');
      } else if (event.key === '3') {
        event.preventDefault();
        handleSelectMode('longBreak');
      }
    });

    window.addEventListener('beforeunload', clearTickInterval);
    render();
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initPomodoroApp);
  } else {
    initPomodoroApp();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEFAULT_DURATIONS,
    LONG_BREAK_INTERVAL,
    formatTime,
    createPomodoroState,
    startTimer,
    pauseTimer,
    toggleTimer,
    resetTimer,
    setMode,
    getNextMode,
    advanceMode,
    tickTimer,
    getProgress,
  };
}
