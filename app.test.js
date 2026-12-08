'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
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
} = require('./app.js');

describe('formatTime', () => {
  it('formats standard durations as MM:SS', () => {
    assert.equal(formatTime(1500), '25:00');
    assert.equal(formatTime(300), '05:00');
    assert.equal(formatTime(5), '00:05');
    assert.equal(formatTime(0), '00:00');
  });

  it('formats durations of 60 minutes or longer without wrapping', () => {
    assert.equal(formatTime(3600), '60:00');
    assert.equal(formatTime(6005), '100:05');
  });

  it('floors fractional seconds and clamps invalid values to 00:00', () => {
    assert.equal(formatTime(59.9), '00:59');
    assert.equal(formatTime(-10), '00:00');
    assert.equal(formatTime(Number.NaN), '00:00');
    assert.equal(formatTime(Number.POSITIVE_INFINITY), '00:00');
  });
});

describe('createPomodoroState', () => {
  it('creates default focus state', () => {
    const state = createPomodoroState();
    assert.equal(state.mode, 'focus');
    assert.equal(state.remainingSeconds, DEFAULT_DURATIONS.focus);
    assert.equal(state.totalSeconds, DEFAULT_DURATIONS.focus);
    assert.equal(state.isRunning, false);
    assert.equal(state.completedFocusSessions, 0);
    assert.equal(state.longBreakInterval, LONG_BREAK_INTERVAL);
  });

  it('supports custom durations, interval, and starting mode', () => {
    const state = createPomodoroState({
      durations: { focus: 120, shortBreak: 30, longBreak: 90 },
      longBreakInterval: 2,
      mode: 'shortBreak',
    });
    assert.equal(state.mode, 'shortBreak');
    assert.equal(state.remainingSeconds, 30);
    assert.equal(state.totalSeconds, 30);
    assert.equal(state.durations.focus, 120);
    assert.equal(state.longBreakInterval, 2);
  });

  it('throws RangeError for invalid durations, interval, or mode', () => {
    assert.throws(() => createPomodoroState({ durations: { focus: 0 } }), RangeError);
    assert.throws(() => createPomodoroState({ durations: { shortBreak: -5 } }), RangeError);
    assert.throws(() => createPomodoroState({ durations: { longBreak: Number.NaN } }), RangeError);
    assert.throws(() => createPomodoroState({ longBreakInterval: 0 }), RangeError);
    assert.throws(() => createPomodoroState({ longBreakInterval: 1.5 }), RangeError);
    assert.throws(() => createPomodoroState({ mode: 'invalid' }), RangeError);
  });
});

describe('timer controls (start, pause, toggle, reset)', () => {
  it('starts, pauses, and toggles without mutating original state', () => {
    const initial = createPomodoroState();
    const started = startTimer(initial);
    assert.equal(initial.isRunning, false);
    assert.equal(started.isRunning, true);

    const paused = pauseTimer(started);
    assert.equal(started.isRunning, true);
    assert.equal(paused.isRunning, false);

    assert.equal(toggleTimer(paused).isRunning, true);
    assert.equal(toggleTimer(started).isRunning, false);
  });

  it('resets remaining time and stops a running timer', () => {
    const state = {
      ...startTimer(createPomodoroState({ durations: { focus: 60 } })),
      remainingSeconds: 12,
    };
    const reset = resetTimer(state);
    assert.equal(reset.isRunning, false);
    assert.equal(reset.remainingSeconds, 60);
    assert.equal(reset.totalSeconds, 60);
  });

  it('resets remaining time when starting from 0 seconds', () => {
    const depleted = {
      ...createPomodoroState({ durations: { focus: 45 } }),
      remainingSeconds: 0,
    };
    const started = startTimer(depleted);
    assert.equal(started.isRunning, true);
    assert.equal(started.remainingSeconds, 45);
    assert.equal(started.totalSeconds, 45);
  });
});

describe('setMode', () => {
  it('switches modes, stops running timer, and loads mode duration', () => {
    const runningFocus = startTimer(createPomodoroState());
    const shortBreak = setMode(runningFocus, 'shortBreak');
    assert.equal(shortBreak.mode, 'shortBreak');
    assert.equal(shortBreak.isRunning, false);
    assert.equal(shortBreak.remainingSeconds, DEFAULT_DURATIONS.shortBreak);
    assert.equal(shortBreak.totalSeconds, DEFAULT_DURATIONS.shortBreak);

    const longBreak = setMode(shortBreak, 'longBreak');
    assert.equal(longBreak.mode, 'longBreak');
    assert.equal(longBreak.remainingSeconds, DEFAULT_DURATIONS.longBreak);
  });

  it('throws RangeError on unknown mode', () => {
    const state = createPomodoroState();
    assert.throws(() => setMode(state, 'unknown'), RangeError);
  });
});

describe('tickTimer and cycle transitions', () => {
  it('does nothing when paused', () => {
    const paused = createPomodoroState();
    const result = tickTimer(paused);
    assert.equal(result.completed, false);
    assert.equal(result.completedMode, null);
    assert.equal(result.state.remainingSeconds, paused.remainingSeconds);
  });

  it('decrements remainingSeconds by 1 while running', () => {
    const running = startTimer(createPomodoroState({ durations: { focus: 10 } }));
    const result = tickTimer(running);
    assert.equal(result.completed, false);
    assert.equal(result.completedMode, null);
    assert.equal(result.state.remainingSeconds, 9);
    assert.equal(result.state.isRunning, true);
  });

  it('completes a focus session into shortBreak and increments completedFocusSessions', () => {
    const almostDone = {
      ...startTimer(createPomodoroState({ durations: { focus: 10, shortBreak: 5 } })),
      remainingSeconds: 1,
    };
    const result = tickTimer(almostDone);
    assert.equal(result.completed, true);
    assert.equal(result.completedMode, 'focus');
    assert.equal(result.state.mode, 'shortBreak');
    assert.equal(result.state.isRunning, false);
    assert.equal(result.state.remainingSeconds, 5);
    assert.equal(result.state.completedFocusSessions, 1);
  });

  it('transitions to longBreak on every 4th completed focus session', () => {
    assert.equal(getNextMode('focus', 1, 4), 'shortBreak');
    assert.equal(getNextMode('focus', 4, 4), 'longBreak');
    assert.equal(getNextMode('shortBreak', 4, 4), 'focus');
    assert.equal(getNextMode('longBreak', 4, 4), 'focus');

    const fourthFocus = {
      ...startTimer(
        createPomodoroState({ durations: { focus: 10, shortBreak: 5, longBreak: 20 } })
      ),
      completedFocusSessions: 3,
      remainingSeconds: 1,
    };
    const result = tickTimer(fourthFocus);
    assert.equal(result.completed, true);
    assert.equal(result.state.mode, 'longBreak');
    assert.equal(result.state.remainingSeconds, 20);
    assert.equal(result.state.completedFocusSessions, 4);
  });

  it('transitions from shortBreak or longBreak back to focus without incrementing count', () => {
    const shortBreakAlmostDone = {
      ...startTimer(createPomodoroState({ mode: 'shortBreak', durations: { focus: 15, shortBreak: 5 } })),
      completedFocusSessions: 2,
      remainingSeconds: 1,
    };
    const shortResult = tickTimer(shortBreakAlmostDone);
    assert.equal(shortResult.completed, true);
    assert.equal(shortResult.completedMode, 'shortBreak');
    assert.equal(shortResult.state.mode, 'focus');
    assert.equal(shortResult.state.remainingSeconds, 15);
    assert.equal(shortResult.state.completedFocusSessions, 2);

    const longBreakAlmostDone = {
      ...startTimer(createPomodoroState({ mode: 'longBreak', durations: { focus: 15, longBreak: 10 } })),
      completedFocusSessions: 4,
      remainingSeconds: 1,
    };
    const longResult = tickTimer(longBreakAlmostDone);
    assert.equal(longResult.completed, true);
    assert.equal(longResult.completedMode, 'longBreak');
    assert.equal(longResult.state.mode, 'focus');
    assert.equal(longResult.state.completedFocusSessions, 4);
  });
});

describe('advanceMode', () => {
  it('skips focus to shortBreak without incrementing completedFocusSessions by default', () => {
    const state = startTimer(createPomodoroState({ durations: { focus: 10, shortBreak: 5 } }));
    const skipped = advanceMode(state);
    assert.equal(skipped.mode, 'shortBreak');
    assert.equal(skipped.isRunning, false);
    assert.equal(skipped.remainingSeconds, 5);
    assert.equal(skipped.completedFocusSessions, 0);
  });

  it('skips from break back to focus', () => {
    const state = createPomodoroState({ mode: 'longBreak', durations: { focus: 25, longBreak: 15 } });
    const skipped = advanceMode(state);
    assert.equal(skipped.mode, 'focus');
    assert.equal(skipped.remainingSeconds, 25);
  });
});

describe('getProgress', () => {
  it('computes progress clamped to [0, 1] and handles zero totalSeconds', () => {
    const initial = createPomodoroState({ durations: { focus: 100 } });
    assert.equal(getProgress(initial), 0);
    assert.equal(getProgress({ ...initial, remainingSeconds: 50 }), 0.5);
    assert.equal(getProgress({ ...initial, remainingSeconds: 0 }), 1);
    assert.equal(getProgress({ ...initial, totalSeconds: 0 }), 0);
  });
});
