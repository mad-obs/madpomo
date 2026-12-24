/* ==========================================================================
   madpomo — the pomodoro timer

   The timer lives in the sidebar, and the sidebar is on every page, so this
   file runs everywhere. Its whole state is in localStorage under
   madpomo.timer, and a running clock is caught up from `savedAt` on load —
   that is what lets the countdown survive navigating to the report and back.

   Two counters on purpose:
     currentCycle       the pomodoro being attempted right now (1..cycleLength)
     completedPomodoros how many reached 00:00, ever
   They are allowed to disagree. That is what makes "abandon a focus session,
   take a break, start again" move on to the next pomodoro instead of repeating it.
   ========================================================================== */

window.MP = window.MP || {};

MP.timer = (function () {
  const clock = document.getElementById("clock");
  const startBtn = document.getElementById("start-btn");
  const breakBtn = document.getElementById("break-btn");
  const resetBtn = document.getElementById("reset-btn");
  const phaseLabel = document.getElementById("phase-label");
  const currentTaskLabel = document.getElementById("current-task-label");

  // A page without the timer markup (or a half-wired one) must not throw.
  if (!clock || !startBtn || !breakBtn || !resetBtn || !phaseLabel || !currentTaskLabel) {
    return null;
  }

  const baseTitle = document.title;
  let intervalId = null;
  let lastTickAt = Date.now();
  let audioContext = null;

  // the three seconds at 00:00, or null when there is no wait
  let advanceId = null;

  const CUT_SHORT_TEXT = "pomodoro ended early.";

  function defaultState() {
    return {
      currentPhase: "focus",
      currentCycle: 1,
      completedPomodoros: 0,
      currentTaskId: null,
      timeLeft: null,
      isRunning: false,
      savedAt: null,
      sessionStartedAt: null,
      sessionPauses: 0,
      sessionTotal: null
    };
  }

  const state = Object.assign(defaultState(), MP.read(MP.KEYS.timer, {}));

  /* ---- helpers ---------------------------------------------------------- */

  function isLongBreakDue() {
    return state.currentCycle >= MP.settings.cycleLength;
  }

  function phaseLength(phase) {
    if (phase === "focus") return MP.settings.focusMinutes * 60;
    if (isLongBreakDue()) return MP.settings.longBreakMinutes * 60;
    return MP.settings.shortBreakMinutes * 60;
  }

  function findTask(id) {
    if (id === null) return null;
    return MP.tasks.find(function (task) {
      return task.id === id;
    }) || null;
  }

  function save() {
    state.savedAt = Date.now();
    MP.write(MP.KEYS.timer, state);
  }

  /* ---- feedback: beep + desktop notification ---------------------------- */

  function beep() {
    if (!MP.settings.sound) return;

    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (audioContext === null) audioContext = new Ctx();

      // A browser suspends audio created without a click behind it.
      if (audioContext.state === "suspended") audioContext.resume();

      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "square";
      oscillator.frequency.value = 660;
      gain.gain.setValueAtTime(0.0001, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.08, audioContext.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioContext.currentTime + 0.45);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start();
      oscillator.stop(audioContext.currentTime + 0.5);
    } catch (error) {
      console.warn("madpomo: could not play the end-of-session tone.", error);
    }
  }

  function notify(title, body) {
    if (!MP.settings.desktopNotifications) return;

    try {
      if (!MP.canNotify() || Notification.permission !== "granted") return;
      MP.showNotification(MP.translate(title), MP.translate(body));
    } catch (error) {
      console.warn("madpomo: could not show a notification.", error);
    }
  }

  /* ---- the focus-session log -------------------------------------------- */

  function openSession() {
    if (state.currentPhase !== "focus") return;
    if (state.sessionStartedAt !== null) return;
    state.sessionStartedAt = Date.now();
    state.sessionPauses = 0;
    state.sessionTotal = state.timeLeft;
  }

  /* Writes one row to madpomo.sessions and says whether it wrote one.

     `endedBy` names what stopped the session, because there are three
     outcomes and a boolean holds two. The clock reaching 00:00 is
     follow-through. Finishing the task is not a failure either, so the report
     keeps it out of the percentage rather than counting it on one side.
     Everything else gave up. */
  function closeSession(endedBy, endedAt) {
    if (state.sessionStartedAt === null) return false;

    const total = state.sessionTotal === null ? 0 : state.sessionTotal;
    const seconds = Math.max(0, total - Math.max(0, state.timeLeft));
    const task = findTask(state.currentTaskId);
    const startedAt = state.sessionStartedAt;

    state.sessionStartedAt = null;
    const pauses = state.sessionPauses;
    state.sessionPauses = 0;
    state.sessionTotal = null;

    // Under 5 seconds is a misclick, not a session.
    if (seconds < 5) return false;

    /* Another tab with the board open runs its own copy of this clock and
       reaches 00:00 too. Both would log the same session, so whoever gets
       here second backs off. */
    const already = MP.loadSessions().some(function (logged) {
      return logged.startedAt === startedAt && logged.taskId === state.currentTaskId;
    });
    if (already) return false;

    MP.logSession({
      id: Date.now(),
      taskId: state.currentTaskId,
      taskTitle: task ? task.title : "no task",
      startedAt: startedAt,
      endedAt: endedAt || Date.now(),
      seconds: seconds,
      endedBy: endedBy,
      /* Derived, never passed in. A log written before endedBy existed has
         only this field, and MP.sessionOutcome falls back to it, so old rows
         and restored backups keep reading the way they always did. */
      completed: endedBy === "clock",
      pauses: pauses
    });

    return true;
  }

  /* The clock ran out while nobody was there to run it: the app was closed, or
     the computer slept through a whole phase. Counting that as a pomodoro
     would be a guess, so the session is logged as not finished, with the time
     up to the last second the app was seen running. */
  function endUnseen(lastSeenAt) {
    stopClock();

    if (state.currentPhase === "break") {
      nextPhase(false);
      return;
    }

    if (closeSession("app-closed", lastSeenAt)) {
      MP.notice({
        text: "madpomo was not running when that pomodoro reached 00:00. the report has it as not finished."
      });
    }
    preparePhase("focus", false);
  }

  /* ---- undo -------------------------------------------------------------
     Reset, break, focus on another task, and finish on the task being counted
     all throw the clock away. This is the clock as it was, for the undo button
     to put back.
     --------------------------------------------------------------------- */

  function snapshot() {
    return Object.assign({}, state);
  }

  /* The time spent deciding is not charged.

     After reset or finish the clock is idle, and if something else is being
     counted by now, that is the one to keep. Focus on another task and break
     start a clock of their own, so their undo replaces a running one. */
  function restore(before, overRunning) {
    if (!overRunning && (state.isRunning || state.sessionStartedAt !== null)) return;

    clearTimeout(advanceId);
    advanceId = null;
    stopClock();
    if (before.sessionStartedAt !== null) {
      MP.removeSession(before.sessionStartedAt, before.currentTaskId);
    }
    Object.assign(state, before);
    if (before.isRunning) startClock();
    save();
    render();
  }

  /* The main button starts and pauses whatever phase the clock is in. A waiting
     break says so, because "start" alone read as the next pomodoro, and a
     paused clock says it goes on from where it stopped. */
  function startLabel() {
    if (state.isRunning) return "pause";

    // in the three seconds at 00:00 the button already acts on the next phase
    if (state.timeLeft <= 0) return state.currentPhase === "focus" ? "start break" : "start";

    if (state.currentPhase === "break") return state.timeLeft === idleLength ? "start break" : "resume";
    return state.sessionStartedAt === null ? "start" : "resume";
  }

  /* What the clock is doing with the task it is on, for the line over the
     card's title. Null when it is doing nothing: a clock that was reset, or a
     pomodoro that waits to be started. */
  function taskState() {
    if (state.currentPhase === "break") return state.timeLeft > 0 ? "break" : null;
    if (state.isRunning) return "focus";
    if (state.timeLeft <= 0) return "break";
    return state.sessionStartedAt === null ? null : "paused";
  }

  // the board, on its own page
  let onRender = null;

  /* ---- render ----------------------------------------------------------- */

  function render() {
    clock.textContent = MP.formatClock(state.timeLeft);

    if (state.currentPhase === "focus") {
      phaseLabel.textContent = "//focus | #" + state.currentCycle + " of " + MP.settings.cycleLength;
    } else {
      phaseLabel.textContent = isLongBreakDue() ? "//long break" : "//break";
    }

    /* mobile.js reads this one, because the label is translated. Before the
       label, whose change is what it listens for. */
    startBtn.dataset.running = state.isRunning;
    startBtn.textContent = startLabel();
    breakBtn.textContent = state.currentPhase === "break" ? "skip break" : "break";

    const task = findTask(state.currentTaskId);
    currentTaskLabel.textContent = "current task: " + (task ? task.title : "none");

    document.title = state.isRunning
      ? MP.formatClock(state.timeLeft) + " " + baseTitle
      : baseTitle;

    if (onRender) onRender();
  }

  /* ---- running ---------------------------------------------------------- */

  function stopClock() {
    if (intervalId !== null) clearInterval(intervalId);
    intervalId = null;
    state.isRunning = false;
  }

  function startClock() {
    stopClock();
    openSession();
    state.isRunning = true;
    lastTickAt = Date.now();
    intervalId = setInterval(tick, 1000);
    save();
    render();
  }

  /* Measured against the wall clock, not counted in ticks: a background tab
     gets throttled, and a tick-counting timer would drift behind.

     Only whole seconds are taken, and the remainder is carried rather than
     thrown away by resetting to `now`. Both halves matter. Flooring the
     elapsed time at one second used to make a throttled tab race: coming
     back to it fires the queued ticks back to back, and each one charged a
     full second even though microseconds had passed. Resetting to `now`
     dropped the leftover milliseconds on every tick, which is the opposite
     error, a clock running slightly slow. */
  function tick() {
    const now = Date.now();
    const elapsed = Math.floor((now - lastTickAt) / 1000);
    if (elapsed < 1) return;
    MP.reloadIfWaiting();

    /* One tick longer than a whole phase is a computer waking up, not a slow
       tab. Browsers space ticks up to about a minute apart in a hidden tab, so
       the five minutes keep a one-minute phase from being caught by this. */
    if (elapsed > Math.max(phaseLength(state.currentPhase), 5 * 60)) {
      endUnseen(lastTickAt);
      MP.dataChanged();
      return;
    }
    lastTickAt = lastTickAt + elapsed * 1000;
    state.timeLeft = state.timeLeft - elapsed;

    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      phaseFinished();
      return;
    }

    render();
    save();
  }

  /* The length an untouched clock shows, so a changed setting can tell a clock
     nobody has started from a paused one. */
  let idleLength = null;

  function preparePhase(phase, autorun) {
    state.currentPhase = phase;
    state.timeLeft = phaseLength(phase);
    idleLength = state.timeLeft;
    stopClock();

    if (autorun) {
      startClock();
    } else {
      save();
      render();
    }
  }

  /* What comes after the phase on the clock. */
  function nextPhase(autorun) {
    if (state.currentPhase === "focus") {
      preparePhase("break", autorun);
      return;
    }
    state.currentCycle = (state.currentCycle % MP.settings.cycleLength) + 1;
    preparePhase("focus", autorun);
  }

  /* The same, started if auto-start is on. A long break closes the cycle, so
     the first pomodoro of the next one always waits for a click. */
  function autoAdvance() {
    advanceId = null;
    const closesCycle = state.currentPhase === "break" && isLongBreakDue();
    nextPhase(MP.settings.autoStart && !closesCycle);
  }

  /* Every control calls this first. In the three seconds at 00:00 the phase is
     already over, so the wait is called off and the button acts on the phase
     that was coming. Left alone, the wait replaced whatever the button had
     just started. */
  function settle() {
    if (advanceId === null) return;
    clearTimeout(advanceId);
    advanceId = null;
    nextPhase(false);
  }

  function phaseFinished() {
    stopClock();
    const wasFocus = state.currentPhase === "focus";

    if (wasFocus) {
      /* Only count the pomodoro if this tab is the one that logged it —
         otherwise a second tab would bump the task's counter again. */
      if (closeSession("clock")) {
        state.completedPomodoros = state.completedPomodoros + 1;

        const task = findTask(state.currentTaskId);
        if (task) {
          task.cyclesUsed = task.cyclesUsed + 1;
          MP.saveTasks();
        }
      }

      notify("focus done", "pomodoro #" + state.currentCycle + " finished. take a break.");
    } else {
      notify("break over", "back to it.");
    }

    beep();
    MP.hideUndo();   // the clock an undo would put back is a whole phase ago
    save();
    render();
    MP.dataChanged();

    /* Three seconds on 00:00 so the end of a session is visible, then move on,
       or as soon as a button is pressed. */
    advanceId = setTimeout(autoAdvance, 3000);
  }

  /* ---- controls --------------------------------------------------------- */

  startBtn.addEventListener("click", function () {
    settle();

    if (state.isRunning) {
      if (state.currentPhase === "focus") state.sessionPauses = state.sessionPauses + 1;
      stopClock();
      save();
      render();
      return;
    }

    MP.hideUndo();
    startClock();
  });

  breakBtn.addEventListener("click", function () {
    // the button says "skip break" during one, also in the wait at its end
    const skips = state.currentPhase === "break";
    settle();
    MP.hideUndo();

    if (skips) {
      if (state.currentPhase === "break") nextPhase(true);
      else startClock();
      return;
    }
    if (state.currentPhase === "break") {
      startClock();
      return;
    }

    const before = snapshot();
    const logged = closeSession("break");
    preparePhase("break", true);
    if (logged) offerToGoBack(before);
    MP.dataChanged();
  });

  /* Break and focus on another task end the running pomodoro with one click. */
  function offerToGoBack(before, alsoUndo) {
    MP.notice({
      text: CUT_SHORT_TEXT,
      undo: function () {
        restore(before, true);
        if (alsoUndo) alsoUndo();
        MP.dataChanged();
      }
    });
  }

  resetBtn.addEventListener("click", function () {
    settle();
    const before = snapshot();
    closeSession("reset");
    stopClock();
    state.timeLeft = phaseLength(state.currentPhase);
    idleLength = state.timeLeft;
    save();
    render();
    MP.dataChanged();

    if (before.timeLeft === state.timeLeft) return;   // nothing was lost
    MP.notice({
      text: "timer reset.",
      undo: function () {
        restore(before);
        MP.dataChanged();
      }
    });
  });

  /* "p" for start and pause, on every page, because the timer is on every
     page. Not while typing, and not behind a dialog. */
  document.addEventListener("keydown", function (event) {
    if (!MP.isShortcut(event, "p")) return;
    event.preventDefault();
    startBtn.click();
  });

  /* ---- start-up: catch up a clock left running elsewhere ---------------- */

  /* A clock saved by a damaged or older copy must not show NaN. */
  if (!Number.isFinite(state.timeLeft)) {
    state.timeLeft = phaseLength(state.currentPhase);
    state.isRunning = false;
    state.sessionStartedAt = null;
  }

  /* Going from one page to another takes a second or two. Anything longer
     means the app was closed. */
  const PAGE_CHANGE_SECONDS = 10;
  let endedUnseen = false;

  if (state.isRunning && state.savedAt) {
    const away = Math.max(0, Math.floor((Date.now() - state.savedAt) / 1000));

    if (away >= state.timeLeft && away > PAGE_CHANGE_SECONDS) {
      endedUnseen = true;
    } else {
      state.timeLeft = state.timeLeft - away;
    }
  }

  /* The page changed, or the app closed, in the three seconds at 00:00. The
     phase was over and counted, so this goes on from the next one. */
  if (!state.isRunning && state.timeLeft <= 0) {
    const justNow = state.savedAt && Date.now() - state.savedAt <= PAGE_CHANGE_SECONDS * 1000;
    if (justNow) autoAdvance();
    else nextPhase(false);
  }

  // a pomodoro nobody started is always a full one; a paused break keeps its time
  if (!state.isRunning && state.currentPhase === "focus" && state.sessionStartedAt === null) {
    state.timeLeft = phaseLength("focus");
  }
  idleLength = phaseLength(state.currentPhase);

  render();

  if (endedUnseen) {
    endUnseen(state.savedAt);
  } else if (state.isRunning && intervalId === null) {
    if (state.timeLeft <= 0) {
      state.timeLeft = 0;
      phaseFinished();
    } else {
      startClock();
    }
  } else {
    save();
  }

  /* The task being counted is leaving the clock. */
  function releaseTask(taskId, endedBy) {
    if (state.currentTaskId !== taskId) return null;

    // a break, and the wait at 00:00, are not counting the task: they go on
    if (state.currentPhase === "break" || advanceId !== null) {
      state.currentTaskId = null;
      save();
      render();
      return function () {
        if (state.currentTaskId === null) state.currentTaskId = taskId;
        save();
        render();
      };
    }

    const before = snapshot();
    closeSession(endedBy);
    stopClock();
    state.currentTaskId = null;
    /* A full clock again. Left where it stopped, the next start would run only
       the rest of it and count that as a whole pomodoro. */
    state.timeLeft = phaseLength(state.currentPhase);
    idleLength = state.timeLeft;
    save();
    render();
    return function () { restore(before); };
  }

  /* ---- what the other pages are allowed to do --------------------------- */

  return {
    /* The board's "focus" button: adopt a task and start its pomodoro. During
       a break that is the next pomodoro, not the last one again. `alsoUndo`
       puts back what the board changed for it. */
    focusTask: function (taskId, alsoUndo) {
      settle();
      MP.hideUndo();
      const before = snapshot();
      const logged = closeSession("refocus");
      state.currentTaskId = taskId;
      if (state.currentPhase === "break") nextPhase(true);
      else preparePhase("focus", true);
      if (logged) offerToGoBack(before, alsoUndo);
      MP.dataChanged();
    },

    /* The board's "finish" button on the task being focused. The pomodoro is
       cut short by the work being done, which used to be logged as giving up
       on it. Returns what an undo has to call, or null. */
    taskFinished: function (taskId) {
      return releaseTask(taskId, "task-finished");
    },

    /* A cancelled or deleted task cannot stay the current one. */
    taskRemoved: function (taskId) {
      releaseTask(taskId, "task-removed");
    },

    currentTaskId: function () {
      return state.currentTaskId;
    },

    taskState: taskState,

    /* Called on every render, which is once a second while the clock runs. */
    watch: function (listener) {
      onRender = listener;
    },

    /* Settings changed a length: re-measure a clock nobody has started. */
    settingsChanged: function () {
      if (state.currentCycle > MP.settings.cycleLength) state.currentCycle = MP.settings.cycleLength;
      if (!state.isRunning && state.sessionStartedAt === null && state.timeLeft === idleLength) {
        state.timeLeft = phaseLength(state.currentPhase);
      }
      idleLength = phaseLength(state.currentPhase);
      save();
      render();
    },

    render: render
  };
})();
