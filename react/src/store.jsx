/* ==========================================================================
   madpomo (React) — the one store

   Tasks, settings, the session log and the timer live here, in a context the
   whole app reads from. In the plain-JS build the sidebar timer was a
   separate script on every page; here it is state that outlives the view you
   are looking at, which is the point of making this a single app.
   ========================================================================== */

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import * as db from "./lib/storage.js";
import { translate } from "./lib/i18n.js";
import { canNotify, showNotification } from "./lib/notify.js";

const MadpomoContext = createContext(null);

export function useMadpomo() {
  const value = useContext(MadpomoContext);
  if (!value) throw new Error("useMadpomo must be used inside <MadpomoProvider>");
  return value;
}

/* How long a phase lasts. The cycle decides whether a break is short or long. */
function lengthFor(phase, cycle, settings) {
  if (phase === "focus") return settings.focusMinutes * 60;
  return (cycle >= settings.cycleLength ? settings.longBreakMinutes : settings.shortBreakMinutes) * 60;
}

/* Is this key press a shortcut, and this one? Not while something is being
   typed, not behind a dialog, and not as part of a browser shortcut. */
export function isShortcut(event, key) {
  if (event.key.toLowerCase() !== key) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
  if (event.target.closest && event.target.closest("input:not([type=checkbox]):not([type=range]), textarea, select")) {
    return false;
  }
  return document.querySelector("dialog[open]") === null;
}

/* A focus session opens the moment the clock starts running. */
function openSession(timer) {
  if (timer.phase !== "focus" || timer.sessionStartedAt !== null) return timer;
  return { ...timer, sessionStartedAt: Date.now(), sessionPauses: 0, sessionTotal: timer.timeLeft };
}

const clearSession = (t) => ({ ...t, sessionStartedAt: null, sessionPauses: 0, sessionTotal: null });

/* A language switch reloads the page and takes a second or two. Anything
   longer means the app was closed. */
const RELOAD_SECONDS = 10;

/* What comes after a phase that reached 00:00, waiting for a click. */
function afterPhase(timer, settings) {
  const phase = timer.phase === "focus" ? "break" : "focus";
  const cycle = phase === "focus" ? (timer.cycle % settings.cycleLength) + 1 : timer.cycle;
  return { ...clearSession(timer), phase, cycle, timeLeft: lengthFor(phase, cycle, settings), isRunning: false };
}

/* The same, started if auto-start is on. A long break closes the cycle, so
   the first pomodoro of the next one always waits. */
function autoAdvance(timer, settings) {
  const next = afterPhase(timer, settings);
  const closesCycle = timer.phase === "break" && timer.cycle >= settings.cycleLength;
  return settings.autoStart && !closesCycle ? openSession({ ...next, isRunning: true }) : next;
}

const CUT_SHORT_TEXT = "pomodoro ended early.";

const UNSEEN_TEXT =
  "madpomo was not running when that pomodoro reached 00:00. the report has it as not finished.";

/* A clock that ran out while nobody was there: back to an idle focus. A break
   that ended that way moves on to the next pomodoro, which waits for a click. */
function afterUnseen(timer, settings) {
  if (timer.phase === "break") return afterPhase(timer, settings);
  return {
    ...clearSession(timer),
    timeLeft: lengthFor("focus", timer.cycle, settings),
    isRunning: false
  };
}

/* Runs once, when the module loads, and not in a useState initialiser: it can
   write to the log, and React calls initialisers twice in development. */
const launch = (() => {
  const settings = db.loadSettings();
  const timer = db.loadTimer();

  if (timer.timeLeft === null) timer.timeLeft = lengthFor(timer.phase, timer.cycle, settings);
  const away = timer.savedAt ? Math.max(0, Math.floor((Date.now() - timer.savedAt) / 1000)) : Infinity;

  if (!timer.isRunning) {
    /* Closed in the three seconds at 00:00: the phase was over and counted, so
       this starts from the next one instead of repeating it. */
    if (timer.timeLeft <= 0) {
      const next = away <= RELOAD_SECONDS ? autoAdvance : afterPhase;
      return { timer: next(timer, settings), unseen: false };
    }
    // a pomodoro nobody started is always a full one; a paused break keeps its time
    if (timer.phase === "focus" && timer.sessionStartedAt === null) {
      return { timer: { ...timer, timeLeft: lengthFor("focus", timer.cycle, settings) }, unseen: false };
    }
    return { timer, unseen: false };
  }

  if (!timer.savedAt) return { timer, unseen: false };
  if (away < timer.timeLeft || away <= RELOAD_SECONDS) {
    return { timer: { ...timer, timeLeft: timer.timeLeft - away }, unseen: false };
  }

  const unseen = db.logUnseen(timer, timer.savedAt);
  return { timer: afterUnseen(timer, settings), unseen };
})();

export function MadpomoProvider({ children }) {
  const [settings, setSettings] = useState(db.loadSettings);
  const [tasks, setTasks] = useState(db.loadTasks);
  const [sessions, setSessions] = useState(db.loadSessions);
  const [columns, setColumns] = useState(db.loadColumns);

  const [timer, setTimer] = useState(launch.timer);

  // the wait at 00:00, or null when there is none
  const advanceRef = useRef(null);

  /* What is happening right now, for the callbacks that run later: undo, and
     the tick. */
  const timerRef = useRef(timer);
  timerRef.current = timer;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  /* ---- messages in the corner -----------------------------------------
     One at a time: a change that could not be saved, a pomodoro that ended
     while the app was closed, or an undo. Notice.jsx draws it.
     --------------------------------------------------------------------- */

  const [notice, setNotice] = useState(launch.unseen ? { text: UNSEEN_TEXT } : null);

  const showNotice = useCallback((next) => {
    // a failed save outranks everything: it stays until a save works
    setNotice((current) => (current && current.failedSave && !next.failedSave ? current : next));
  }, []);

  const hideNotice = useCallback(() => setNotice(null), []);
  const hideUndo = useCallback(() => setNotice((current) => (current && current.undo ? null : current)), []);

  /* Before the effects that save, so it hears about the first ones too. */
  useEffect(() => {
    let said = false;

    db.watchSaves((key, saved) => {
      if (saved) {
        if (db.hasUnsaved()) return;
        said = false;
        setNotice((current) => (current && current.failedSave ? null : current));
        return;
      }

      /* The clock saves itself every second, so a dismissed message would be
         back a second later. It only returns for a change the user made. */
      if (key === db.KEYS.timer && said) return;
      said = true;
      setNotice((current) =>
        current && current.failedSave
          ? current
          : {
              failedSave: true,
              text: "your last change was not saved. the storage on this device is full or blocked. export a copy so you do not lose it."
            }
      );
    });

    return () => db.watchSaves(() => {});
  }, []);

  /* ---- another window saved something ---------------------------------
     Every save writes a whole list, so a window working from an old copy
     would put back what the other one had just changed. When another window
     saves, this one reads everything again. It waits a moment first, because
     an import or a deleted column arrives as several saves in a row, and tasks
     read without their columns would be moved out of them.
     --------------------------------------------------------------------- */

  const reloadIfWaitingRef = useRef(() => {});

  /* What the last reload read. The effects below must not save it back: the
     other window may have saved again in the meantime, and this would be the
     older copy. */
  const loadedRef = useRef({});

  useEffect(() => {
    let waiting = null;

    function reload() {
      clearTimeout(waiting);
      waiting = null;
      if (db.hasUnsaved()) return;
      const fresh = {
        columns: db.loadColumns(),
        tasks: db.loadTasks(),
        settings: db.loadSettings()
      };
      loadedRef.current = fresh;
      setColumns(fresh.columns);
      setTasks(fresh.tasks);
      setSessions(db.loadSessions());
      setSettings(fresh.settings);
    }

    function reloadSoon() {
      clearTimeout(waiting);
      waiting = setTimeout(reload, 60);
    }

    /* The clock calls this before each tick. A hidden window's timeouts are
       held back for up to a second, and a session ending in that second would
       save the old list over the new one. */
    reloadIfWaitingRef.current = () => {
      if (waiting !== null) reload();
    };

    function onStorage(event) {
      // the clock is saved every second, and each window keeps its own
      if (event.key === db.KEYS.timer || event.key === db.KEYS.tutorial) return;
      reloadSoon();
    }

    // a window the browser put to sleep may have missed those messages
    function onVisible() {
      if (document.visibilityState === "visible") reloadSoon();
    }

    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(waiting);
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  /* ---- persistence ---------------------------------------------------- */

  useEffect(() => {
    if (settings !== loadedRef.current.settings) db.saveSettings(settings);
  }, [settings]);
  useEffect(() => {
    if (tasks !== loadedRef.current.tasks) db.write(db.KEYS.tasks, tasks);
  }, [tasks]);
  useEffect(() => {
    if (columns !== loadedRef.current.columns) db.write(db.KEYS.columns, columns);
  }, [columns]);

  /* A task whose column no longer exists would render nowhere, so it goes
     back to the first open column rather than quietly vanishing — which is
     what catches an import from a board with columns this one does not have. */
  useEffect(() => {
    const known = {};
    columns.forEach((column) => {
      known[column.id] = true;
    });

    const orphaned = tasks.some((task) => !known[task.status]);
    if (!orphaned) return;

    const fallback = db.firstOpenColumn(columns);
    setTasks((list) => list.map((task) => (known[task.status] ? task : { ...task, status: fallback })));
  }, [columns, tasks]);
  useEffect(() => db.write(db.KEYS.timer, { ...timer, savedAt: Date.now() }), [timer]);

  /* ---- sound and notifications ---------------------------------------- */

  const audioRef = useRef(null);

  const beep = useCallback(() => {
    if (!settings.sound) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioRef.current) audioRef.current = new Ctx();
      const ctx = audioRef.current;
      if (ctx.state === "suspended") ctx.resume();

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = 660;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.5);
    } catch (error) {
      console.warn("madpomo: could not play the end-of-session tone.", error);
    }
  }, [settings.sound]);

  const notify = useCallback(
    (title, body) => {
      if (!settings.desktopNotifications) return;
      try {
        if (!canNotify() || Notification.permission !== "granted") return;
        showNotification(translate(title), translate(body));
      } catch (error) {
        console.warn("madpomo: could not show a notification.", error);
      }
    },
    [settings.desktopNotifications]
  );

  /* ---- the session log ------------------------------------------------ */

  /* Writes one row and says whether it wrote. Called outside state updaters,
     because it touches localStorage and updaters have to stay pure.

     `endedBy` names what stopped the session, because there are three
     outcomes and a boolean holds two. The clock reaching 00:00 is
     follow-through, finishing the task is not a failure either, and the rest
     gave up. sessionOutcome in lib/stats.js reads it. */
  const logSession = useCallback(
    (snapshot, endedBy) => {
      if (snapshot.sessionStartedAt === null) return false;

      const total = snapshot.sessionTotal === null ? 0 : snapshot.sessionTotal;
      const seconds = Math.max(0, total - Math.max(0, snapshot.timeLeft));
      if (seconds < 5) return false; // a misclick, not a session

      const task = tasks.find((t) => t.id === snapshot.taskId);
      const { list, added } = db.appendSession({
        id: Date.now(),
        taskId: snapshot.taskId,
        taskTitle: task ? task.title : "no task",
        startedAt: snapshot.sessionStartedAt,
        endedAt: Date.now(),
        seconds,
        endedBy,
        /* Derived, never passed in. A log written before endedBy existed has
           only this field, and sessionOutcome falls back to it, so old rows
           and restored backups keep reading the way they always did. */
        completed: endedBy === "clock",
        pauses: snapshot.sessionPauses
      });

      if (added) setSessions(list);
      return added;
    },
    [tasks]
  );

  /* Every control changes the clock through here. The ref is updated at once,
     so a second key press in the same moment starts from the first one. */
  const changeTimer = useCallback((next) => {
    timerRef.current = next;
    setTimer(next);
  }, []);

  /* The clock as it was, put back by the undo button. The time spent deciding
     is not charged.

     After reset or finish the clock is idle, and if something else is being
     counted by now, that is the one to keep. Focus on another task and break
     start a clock of their own, so their undo replaces a running one. */
  const restoreTimer = useCallback((before, overRunning = false) => {
    const now = timerRef.current;
    if (!overRunning && (now.isRunning || now.sessionStartedAt !== null)) return;

    clearTimeout(advanceRef.current);
    advanceRef.current = null;
    if (before.sessionStartedAt !== null) {
      setSessions(db.removeSession(before.sessionStartedAt, before.taskId));
    }
    changeTimer(before);
  }, [changeTimer]);

  /* ---- the clock ------------------------------------------------------ */

  const lastTickRef = useRef(Date.now());

  useEffect(() => {
    if (!timer.isRunning) return undefined;

    lastTickRef.current = Date.now();
    const id = setInterval(() => {
      const now = Date.now();
      /* Measured against the wall clock, so a background tab does not drift.
         Whole seconds only, with the remainder carried instead of reset to
         `now`: flooring this at one second made a throttled tab race through
         its queued ticks a second at a time, and resetting dropped the
         leftover milliseconds on every tick. */
      const elapsed = Math.floor((now - lastTickRef.current) / 1000);
      if (elapsed < 1) return;
      reloadIfWaitingRef.current();

      /* One tick longer than a whole phase is a computer waking up, not a slow
         tab. Browsers space ticks up to about a minute apart in a hidden tab,
         so the five minutes keep a one-minute phase from being caught here. */
      const current = timerRef.current;
      if (elapsed > Math.max(lengthFor(current.phase, current.cycle, settingsRef.current), 5 * 60)) {
        if (db.logUnseen(current, lastTickRef.current)) {
          setSessions(db.loadSessions());
          showNotice({ text: UNSEEN_TEXT });
        }
        setTimer(afterUnseen(current, settingsRef.current));
        return;
      }

      lastTickRef.current += elapsed * 1000;
      setTimer((t) => (t.isRunning ? { ...t, timeLeft: t.timeLeft - elapsed } : t));
    }, 1000);

    return () => clearInterval(id);
  }, [timer.isRunning, showNotice]);

  /* Phase over. Logs the pomodoro, then moves on after three seconds, or as
     soon as a button is pressed (`settle`).

     The three-second wait is held in a ref and deliberately NOT cleared by
     this effect's cleanup. It used to be, and that cancelled the advance
     every time: the effect ends by setting isRunning false and timeLeft 0,
     which are its own two dependencies, so React ran the cleanup before the
     timeout could fire and the clock stayed on 00:00 for good. A ref also
     keeps it from running twice for one phase end. */
  const phaseOverRef = useRef(false);

  useEffect(() => {
    if (!timer.isRunning || timer.timeLeft > 0) {
      phaseOverRef.current = false;
      return undefined;
    }

    if (phaseOverRef.current) return undefined;
    phaseOverRef.current = true;

    const wasFocus = timer.phase === "focus";
    let counted = false;

    if (wasFocus) {
      counted = logSession(timer, "clock");
      if (counted) {
        setTasks((list) =>
          list.map((task) => (task.id === timer.taskId ? { ...task, cyclesUsed: task.cyclesUsed + 1 } : task))
        );
      }
      notify("focus done", "pomodoro #" + timer.cycle + " finished. take a break.");
    } else {
      notify("break over", "back to it.");
    }

    beep();
    hideUndo();   // the clock an undo would put back is a whole phase ago
    setTimer((t) => ({
      ...clearSession(t),
      timeLeft: 0,
      isRunning: false,
      completedPomodoros: t.completedPomodoros + (counted ? 1 : 0)
    }));

    // Three seconds on 00:00 so the end of a session is visible.
    clearTimeout(advanceRef.current);
    advanceRef.current = setTimeout(() => {
      advanceRef.current = null;
      setTimer((t) => autoAdvance(t, settingsRef.current));
    }, 3000);

    return undefined;
  }, [timer.isRunning, timer.timeLeft]); // eslint-disable-line react-hooks/exhaustive-deps

  /* The pending advance only has to be dropped if the app itself goes away. */
  useEffect(() => () => clearTimeout(advanceRef.current), []);

  /* A changed length applies at once to a clock nobody has started. A paused
     break has no session to say it was started, so the time itself does. */
  const measuredRef = useRef(settings);

  useEffect(() => {
    const before = measuredRef.current;
    measuredRef.current = settings;

    setTimer((t) => {
      const cycle = Math.min(t.cycle, settings.cycleLength);
      const untouched =
        !t.isRunning && t.sessionStartedAt === null && t.timeLeft === lengthFor(t.phase, t.cycle, before);
      const timeLeft = untouched ? lengthFor(t.phase, cycle, settings) : t.timeLeft;
      return cycle === t.cycle && timeLeft === t.timeLeft ? t : { ...t, cycle, timeLeft };
    });
  }, [settings.focusMinutes, settings.shortBreakMinutes, settings.longBreakMinutes, settings.cycleLength]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ---- controls ------------------------------------------------------- */

  /* Every control asks this for the clock. In the three seconds at 00:00 the
     phase is already over, so the wait is called off and the button acts on
     the phase that was coming. Left alone, the wait replaced whatever the
     button had just started. */
  const settle = useCallback(() => {
    if (advanceRef.current === null) return timerRef.current;
    clearTimeout(advanceRef.current);
    advanceRef.current = null;
    return afterPhase(timerRef.current, settingsRef.current);
  }, []);

  // a break is started and paused like a pomodoro
  const startOrPause = useCallback(() => {
    const now = settle();

    if (now.isRunning) {
      const pauses = now.sessionPauses + (now.phase === "focus" ? 1 : 0);
      changeTimer({ ...now, isRunning: false, sessionPauses: pauses });
      return;
    }

    hideUndo();
    changeTimer(openSession({ ...now, isRunning: true }));
  }, [settle, changeTimer, hideUndo]);

  const skipBreak = useCallback(() => {
    let now = settle();
    if (now.phase === "break") now = afterPhase(now, settingsRef.current);
    hideUndo();
    changeTimer(openSession({ ...now, isRunning: true }));
  }, [settle, changeTimer, hideUndo]);

  const takeBreak = useCallback(() => {
    const now = settle();
    hideUndo();

    if (now.phase === "break") {
      changeTimer({ ...now, isRunning: true });
      return;
    }

    if (logSession(now, "break")) {
      showNotice({ text: CUT_SHORT_TEXT, undo: () => restoreTimer(now, true) });
    }
    changeTimer({ ...clearSession(now), phase: "break", timeLeft: lengthFor("break", now.cycle, settings), isRunning: true });
  }, [settle, changeTimer, settings, logSession, hideUndo, showNotice, restoreTimer]);

  const reset = useCallback(() => {
    const now = settle();
    const full = lengthFor(now.phase, now.cycle, settings);
    logSession(now, "reset");
    changeTimer({ ...clearSession(now), timeLeft: full, isRunning: false });

    if (now.timeLeft === full) return;   // nothing was lost
    showNotice({ text: "timer reset.", undo: () => restoreTimer(now) });
  }, [settle, changeTimer, settings, logSession, showNotice, restoreTimer]);

  /* "p" for start and pause, in every view, because the timer is in every
     view. Not while typing, and not behind a dialog. */
  useEffect(() => {
    function onKey(event) {
      if (!isShortcut(event, "p")) return;
      event.preventDefault();
      startOrPause();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [startOrPause]);

  /* Starts a pomodoro on a task, which also means it is being worked on now,
     from whichever waiting column it sat in. A task already finished or
     cancelled stays where it is. During a break this is the next pomodoro, not
     the last one again. */
  const focusTask = useCallback(
    (taskId) => {
      const now = settle();
      const next = now.phase === "break" ? afterPhase(now, settings) : now;
      hideUndo();

      const task = tasks.find((t) => t.id === taskId);
      const from = columns.find((column) => column.id === (task && task.status));
      const moves = Boolean(from) && from.kind === "open" && task.status !== "in-progress";
      const moveTo = (was, to) =>
        setTasks((list) => list.map((t) => (t.id === taskId && t.status === was ? { ...t, status: to } : t)));

      if (logSession(now, "refocus")) {
        showNotice({
          text: CUT_SHORT_TEXT,
          undo: () => {
            restoreTimer(now, true);
            if (moves) moveTo("in-progress", task.status);
          }
        });
      }

      if (moves) moveTo(task.status, "in-progress");
      changeTimer(
        openSession({
          ...clearSession(next),
          taskId,
          timeLeft: lengthFor("focus", next.cycle, settings),
          isRunning: true
        })
      );
    },
    [settle, changeTimer, tasks, columns, settings, logSession, hideUndo, showNotice, restoreTimer]
  );

  /* The task being counted is leaving the clock. The pomodoro is cut short
     either way, and this used to log both the same. Finishing the work is not
     abandonment; cancelling or deleting it is. */
  const releaseTask = useCallback(
    (taskId, endedBy) => {
      const now = timerRef.current;
      if (now.taskId !== taskId) return;

      // a break, and the wait at 00:00, are not counting the task: they go on
      if (now.phase === "break" || advanceRef.current !== null) {
        changeTimer({ ...now, taskId: null });
        return;
      }

      logSession(now, endedBy);
      /* A full clock again. Left where it stopped, the next start would run
         only the rest of it and count that as a whole pomodoro. */
      changeTimer({
        ...clearSession(now),
        taskId: null,
        isRunning: false,
        timeLeft: lengthFor(now.phase, now.cycle, settings)
      });
    },
    [changeTimer, settings, logSession]
  );

  /* ---- tasks ---------------------------------------------------------- */

  const addTask = useCallback((title, status) => {
    /* On top, where it was typed. At the end of a long column it would land out
       of sight. */
    setTasks((list) =>
      [db.normalizeTask({ id: db.nextId(list), title, status, createdAt: Date.now() })].concat(list)
    );
  }, []);

  const updateTask = useCallback((taskId, patch) => {
    setTasks((list) => list.map((task) => (task.id === taskId ? { ...task, ...patch } : task)));
  }, []);

  const removeTask = useCallback(
    (taskId) => {
      releaseTask(taskId, "task-removed");
      setTasks((list) => list.filter((task) => task.id !== taskId));
    },
    [releaseTask]
  );

  /* One door in, so the timestamps the report needs are always written. */
  const setTaskStatus = useCallback(
    (taskId, status, reason) => {
      if (status === "completed") {
        /* Finishing is one click and stops the clock, so it can be taken back. */
        const task = tasks.find((t) => t.id === taskId);
        const before = timerRef.current;
        const counting = before.taskId === taskId;
        const stopsClock = counting && before.phase === "focus" && advanceRef.current === null;

        releaseTask(taskId, "task-finished");

        if (task) {
          const { status: was, completedAt, cancelledAt } = task;
          showNotice({
            text: "task finished.",
            undo: () => {
              setTasks((list) =>
                list.map((t) => (t.id === taskId ? { ...t, status: was, completedAt, cancelledAt } : t))
              );
              if (stopsClock) restoreTimer(before);
              else if (counting && timerRef.current.taskId === null) {
                changeTimer({ ...timerRef.current, taskId });
              }
            }
          });
        }
      } else if (status === "cancelled") releaseTask(taskId, "task-removed");

      setTasks((list) =>
        list.map((task) => {
          if (task.id !== taskId) return task;
          if (status === "completed") return { ...task, status, completedAt: Date.now(), cancelledAt: null };
          if (status === "cancelled") {
            return {
              ...task,
              status,
              cancelledAt: Date.now(),
              completedAt: null,
              cancelReason: reason === undefined ? task.cancelReason : reason
            };
          }
          // the reason stays with the task, ready if it is cancelled again
          return { ...task, status, completedAt: null, cancelledAt: null };
        })
      );
    },
    [releaseTask, changeTimer, tasks, showNotice, restoreTimer]
  );

  const removeSubtask = useCallback(
    (taskId, index) => {
      const task = tasks.find((t) => t.id === taskId);
      if (!task || !task.subtasks[index]) return;
      const removed = task.subtasks[index];

      updateTask(taskId, { subtasks: task.subtasks.filter((_, i) => i !== index) });
      showNotice({
        text: "subtask deleted.",
        undo: () =>
          setTasks((list) =>
            list.map((t) => {
              if (t.id !== taskId) return t;
              const subtasks = t.subtasks.slice();
              subtasks.splice(index, 0, removed);
              return { ...t, subtasks };
            })
          )
      });
    },
    [tasks, updateTask, showNotice]
  );

  /* ---- columns --------------------------------------------------------
     A new column lands after the last open one, so completed and cancelled
     stay on the right where finish and cancel put things. Deleting one never
     deletes work: its tasks move back to the first open column.
     --------------------------------------------------------------------- */

  const addColumn = useCallback((name) => {
    const clean = String(name).trim();
    if (clean === "") return;

    setColumns((list) => {
      const openCount = list.filter((column) => column.kind === "open").length;
      const next = list.slice();
      next.splice(openCount, 0, {
        id: "col-" + Date.now().toString(36),
        name: clean,
        kind: "open",
        fixed: false
      });
      return next;
    });
  }, []);

  /* Only the ones you added: the app itself names the other four. */
  const renameColumn = useCallback((id, name) => {
    const clean = String(name).trim();
    if (clean === "") return;
    setColumns((list) =>
      list.map((column) => (column.id === id && !column.fixed ? { ...column, name: clean } : column))
    );
  }, []);

  const removeColumn = useCallback((id) => {
    setColumns((list) => {
      const target = list.find((column) => column.id === id);
      if (!target || target.fixed) return list;

      const next = list.filter((column) => column.id !== id);
      const fallback = db.firstOpenColumn(next);

      setTasks((all) =>
        all.map((task) => (task.status === id ? { ...task, status: fallback } : task))
      );

      return next;
    });
  }, []);

  const value = {
    settings,
    setSettings,
    tasks,
    setTasks,
    sessions,
    setSessions,
    timer,
    startOrPause,
    takeBreak,
    skipBreak,
    reset,
    focusTask,
    releaseTask,
    addTask,
    updateTask,
    removeTask,
    removeSubtask,
    setTaskStatus,
    columns,
    addColumn,
    renameColumn,
    removeColumn,
    notice,
    showNotice,
    hideNotice,
    exportData: () => db.exportData({ settings, columns, tasks, sessions }),
    phaseLength: (phase, cycle) => lengthFor(phase, cycle, settings)
  };

  return <MadpomoContext.Provider value={value}>{children}</MadpomoContext.Provider>;
}
