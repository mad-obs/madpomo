/* ==========================================================================
   madpomo (React) — the guided tour

   Same 17 steps as the plain-JS build, same dimming spotlight. Two
   differences, both because this is one app now:

   1. It only mounts on the board, so the steps always have something to
      point at.
   2. Opening it from settings is a route change (#/board?tour=1) instead of
      a page load.
   ========================================================================== */

import { useCallback, useEffect, useRef, useState } from "react";
import { useMadpomo } from "../store.jsx";
import { navigate } from "../hooks/useHashRoute.js";
import * as db from "../lib/storage.js";

const HOLE_PADDING = 6;

const STEPS = [
  {
    title: "welcome to madpomo",
    body: "This is two things in one: a board for what you have to do, and a pomodoro timer for actually doing it. The tour covers both, takes about two minutes, and you can leave at any point."
  },
  {
    title: "the board",
    body: "Four columns to start with: to do, in progress, completed, cancelled. +column adds your own next to them. A task moves between columns when you press a button on its card, or when you drag it there yourself, and the number beside each name counts what is in it right now.",
    target: ".board"
  },
  {
    title: "adding a task",
    body: "The + button on a column adds a task straight into it. Type a title and press Enter to keep it, Escape to throw it away. Every column except completed and cancelled has one.",
    target: '.column[data-status="todo"] [aria-label="add task"]'
  },
  {
    title: "opening a card",
    body: "Click a card's title bar to open it, and the _ button to close it again. Open or closed is remembered per card, so the board looks the way you left it when you come back.",
    target: ".task[data-id]",
    expand: true
  },
  {
    title: "everything is editable",
    body: "Click the due date to pick one, the description to rewrite it, the title to rename it. Every edit saves when you click away or press Escape. There is no save button anywhere in this app.",
    target: ".task__due",
    expand: true
  },
  {
    title: "subtasks",
    body: "Break a task into steps. Click the box to tick one off, the text to rename it, the x to delete it. Subtasks are a checklist for you — they do not affect the timer or any of the numbers.",
    target: ".checklist",
    expand: true
  },
  {
    title: "focus starts the clock",
    body: "Focus is the button that begins a pomodoro for that task. It moves the task to in progress, names it as the current task in the sidebar, and starts the countdown at whatever focus length you have set.",
    target: ".task__footer .btn--primary",
    expand: true
  },
  {
    title: "the timer",
    body: "Start pauses and resumes the countdown. Break ends the pomodoro early and begins a short break. Reset puts the clock back to the start of whatever phase you are in. The clock keeps running while you move between views.",
    target: ".timer"
  },
  {
    title: "cycles of four",
    body: "Pomodoros come in cycles. #1 of 4 is the one you are attempting now. The last one in a cycle earns a long break instead of a short one, and then the count starts again. Both lengths, and how many pomodoros make a cycle, are in settings.",
    target: ".timer .sidebar__title"
  },
  {
    title: "what counts as finished",
    body: "A pomodoro counts when the clock reaches 00:00. Take a break early or hit reset and it is logged as started but not finished. Finishing the task is different — the pomodoro is cut short, but by the work being done, so the report leaves it out of the percentage instead of counting it against you. The share you do reach 00:00 on is your follow-through.",
    target: ".timer__clock"
  },
  {
    title: "finishing and cancelling",
    body: "Finish moves a task to completed. Cancel asks why first and keeps your reason on the card, so abandoned work stays visible instead of quietly disappearing. Only a card already in the cancelled column can be deleted for good.",
    target: ".task__footer",
    expand: true
  },
  {
    title: "dragging",
    body: "Drag a card anywhere — into another column, or up and down inside the one it is in. A grey slot shows where it will land, and the order you leave it in is the order it keeps.",
    target: ".board"
  },
  {
    title: "search",
    body: "Search filters cards by title, description and subtask text as you type. Press / anywhere on the board to jump into it, and the column counts follow the filter.",
    target: ".search"
  },
  {
    title: "the sidebar numbers",
    body: "Task overview counts tasks you have completed today, this week and this month, plus everything you have cancelled. Last 7D counts pomodoros instead — one square per finished pomodoro, with today's row marked in orange.",
    target: ".sidebar .history"
  },
  {
    title: "the report",
    body: "The report turns that log into something readable: follow-through, pauses per pomodoro, total focus time, a row per task, and a four-week trend. It opens in place — the clock keeps running while you read it.",
    target: ".history__report"
  },
  {
    title: "settings",
    body: "Settings holds the timer lengths, cycle length, auto-start, the end-of-session sound, desktop notifications, export and import of your data, and this tutorial if you ever want it again.",
    target: ".header__nav"
  },
  {
    title: "your data stays here",
    body: "There is no account and no server. Everything you type lives in this browser only, which also means clearing your browser data clears madpomo. Export in settings writes a copy you can keep, and import reads it back. That is the whole app — go start a pomodoro."
  }
];

/* A phone is not the desktop layout at a smaller size. The sidebar is a sheet,
   the columns are swiped one at a time, the header links are a tab bar, and a
   card is moved by tapping a column rather than dragging it. Six of the steps
   above describe something that is not on the screen, and five phone-only
   things had nobody to explain them, so the phone gets its own list rather
   than the same one with the nouns swapped. */
const MOBILE_STEPS = [
  {
    title: "welcome to madpomo",
    body: "This is two things in one: a board for what you have to do, and a pomodoro timer for actually doing it. The tour covers both, takes about two minutes, and you can leave at any point."
  },
  {
    title: "four tabs",
    body: "The board, the report, settings, and what this app is. They stay down here wherever you go, and the clock keeps running whichever one you are on.",
    target: ".tabbar"
  },
  {
    title: "one column at a time",
    body: "A column is as wide as the screen, so swipe sideways to get between to do, in progress, completed and cancelled. These chips name every column and count what is in it — tap one to jump straight there instead of swiping.",
    target: ".pager"
  },
  {
    title: "adding a task",
    body: "The + button on a column adds a task straight into it. Type a title and press enter to keep it. Every column except completed and cancelled has one.",
    target: '.column[data-status="todo"] [aria-label="add task"]'
  },
  {
    title: "search",
    body: "Search filters cards by title, description and subtask text as you type, and the column counts follow the filter.",
    target: ".search"
  },
  {
    title: "opening a card",
    body: "Tap a card's title bar to open it, and the _ button to close it again. Open or closed is remembered per card, so the board looks the way you left it when you come back.",
    target: ".task[data-id]",
    expand: true
  },
  {
    title: "everything is editable",
    body: "Tap the due date to pick one, the description to rewrite it, the title to rename it. Every edit saves when you tap away. There is no save button anywhere in this app.",
    target: ".task__due",
    expand: true
  },
  {
    title: "subtasks",
    body: "Break a task into steps. Tap the box to tick one off, the text to rename it, the x to delete it. Subtasks are a checklist for you — they do not affect the timer or any of the numbers.",
    target: ".checklist",
    expand: true
  },
  {
    title: "focus starts the clock",
    body: "Focus is the button that begins a pomodoro for that task. It moves the task to in progress, names it as the current task, and starts the countdown at whatever focus length you have set.",
    target: ".task__footer .btn--primary",
    expand: true
  },
  {
    title: "moving a card",
    body: "A column you have to swipe to is a column you cannot drag onto, so an open card carries a move to row: one tap per column. To reorder a card inside its own column, drag it by the :: grip in its title bar — that is the one spot that drags the card instead of scrolling the column.",
    target: ".task__move",
    expand: true
  },
  {
    title: "finishing and cancelling",
    body: "Finish moves a task to completed. Cancel asks why first and keeps your reason on the card, so abandoned work stays visible instead of quietly disappearing. Only a card already in the cancelled column can be deleted for good.",
    target: ".task__footer",
    expand: true
  },
  {
    title: "the timer bar",
    body: "The clock, the phase, the task you are on, and one start button. It is on every screen, so the timer is never a tab away. Tap the left of it to open the panel underneath.",
    target: ".nowbar"
  },
  {
    title: "the timer panel",
    body: "Start pauses and resumes the countdown. Break ends the pomodoro early and begins a short break. Reset puts the clock back to the start of whatever phase you are in. Drag the handle at the top downwards to put the panel away.",
    target: ".timer"
  },
  {
    title: "cycles of four",
    body: "Pomodoros come in cycles. #1 of 4 is the one you are attempting now. The last one in a cycle earns a long break instead of a short one, and then the count starts again. Both lengths, and how many pomodoros make a cycle, are in settings.",
    target: ".timer .sidebar__title"
  },
  {
    title: "what counts as finished",
    body: "A pomodoro counts when the clock reaches 00:00. Take a break early or hit reset and it is logged as started but not finished. Finishing the task is different — the pomodoro is cut short, but by the work being done, so the report leaves it out of the percentage instead of counting it against you. The share you do reach 00:00 on is your follow-through.",
    target: ".timer__clock"
  },
  {
    title: "the numbers",
    body: "Task overview counts tasks you have completed today, this week and this month, plus everything you have cancelled. Last 7D counts pomodoros instead, one square each, with today's row in orange. The report tab turns the same log into follow-through, pauses per pomodoro, focus time and a four-week trend.",
    target: ".sidebar .history"
  },
  {
    title: "keep it on your home screen",
    body: "Your browser's menu has an add to home screen or install option. madpomo then opens like any other app: no browser bar, and no network needed. There is no account and no server either, so everything you type lives in this browser only — clearing your browser data clears madpomo, and export in settings writes a copy you can keep. Go start a pomodoro."
  }
];

/* Which list the tour walks is read when it starts, not at module load, so a
   phone held sideways on arrival does not pin the wrong one for the session. */
function stepsFor(onPhone) {
  return onPhone ? MOBILE_STEPS : STEPS;
}

/* --------------------------------------------------------------------------
   The tour on a phone

   Four of the steps point at the timer, the clock or the 7-day history — all
   of which live in the sidebar, and the sidebar on a phone is a bottom sheet
   that is closed until something opens it. So the tour opens it for those
   steps and closes it again for the rest, and `tour-running` on the body lets
   mobile.css drop the sheet under the dimming mask while this is going on, so
   the spotlight still means something inside it.
   -------------------------------------------------------------------------- */

const PHONE = "(max-width: 720px)";

// the sheet's transition in mobile.css, plus a frame
const SHEET_MS = 260;

function targetFor(step) {
  return step.target;
}

export default function Tour({ params, onSheetChange }) {
  const { tasks, updateTask, setTasks, releaseTask } = useMadpomo();

  const [running, setRunning] = useState(false);
  const [steps, setSteps] = useState(STEPS);
  const [index, setIndex] = useState(0);
  const [asking, setAsking] = useState(false);

  const welcomeRef = useRef(null);
  const maskRef = useRef(null);
  const panelRef = useRef(null);
  const seededIdRef = useRef(null);
  const highlightRef = useRef(null);
  const frameRef = useRef(null);
  const lastHoleRef = useRef("");
  const handledRef = useRef(false);

  const step = steps[index];

  /* Functional updates, so two quick clicks move two steps: reading `index`
     from the closure would make both of them compute the same next value. */
  const goNext = useCallback(() => setIndex((i) => Math.min(i + 1, steps.length - 1)), [steps.length]);
  const goBack = useCallback(() => setIndex((i) => Math.max(i - 1, 0)), []);

  /* ---- the dim ---------------------------------------------------------
     One overlay with a rectangular hole cut out over the element the step
     is about, repainted every frame so it follows the page as it scrolls.
     --------------------------------------------------------------------- */

  const paintMask = useCallback(() => {
    const mask = maskRef.current;
    if (!mask) return;

    const element = highlightRef.current;
    if (!element) {
      if (lastHoleRef.current !== "none") {
        mask.style.clipPath = "none";
        lastHoleRef.current = "none";
      }
      return;
    }

    const box = element.getBoundingClientRect();
    const left = Math.max(0, box.left - HOLE_PADDING);
    const top = Math.max(0, box.top - HOLE_PADDING);
    const right = Math.min(window.innerWidth, box.right + HOLE_PADDING);
    const bottom = Math.min(window.innerHeight, box.bottom + HOLE_PADDING);

    const key = [left, top, right, bottom].join();
    if (key === lastHoleRef.current) return;
    lastHoleRef.current = key;

    mask.style.clipPath =
      "polygon(0 0, 0 100%, " + left + "px 100%, " +
      left + "px " + top + "px, " + right + "px " + top + "px, " +
      right + "px " + bottom + "px, " + left + "px " + bottom + "px, " +
      left + "px 100%, 100% 100%, 100% 0)";
  }, []);

  useEffect(() => {
    if (!running) return undefined;

    function loop() {
      paintMask();
      frameRef.current = window.requestAnimationFrame(loop);
    }

    loop();
    return () => {
      if (frameRef.current !== null) window.cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [running, paintMask]);

  /* ---- highlighting ----------------------------------------------------
     The class goes on a real DOM node, so it is cleaned off by hand rather
     than rendered: React does not own the board's markup from in here.
     --------------------------------------------------------------------- */

  function clearHighlight() {
    if (highlightRef.current) {
      highlightRef.current.classList.remove("tour-highlight");
      highlightRef.current.style.scrollMarginBottom = "";
    }
    highlightRef.current = null;
  }

  useEffect(() => {
    if (!running) return undefined;

    clearHighlight();
    lastHoleRef.current = "";

    const target = targetFor(step);
    if (!target) {
      if (onSheetChange) onSheetChange(false);
      return undefined;
    }

    /* The card has to be open before the steps about its insides can point
       at anything, and opening it is a state change, so the element only
       exists on the next frame. */
    let timer = null;

    const id = window.requestAnimationFrame(() => {
      const element = document.querySelector(target);
      if (!element) return;

      // a step about the timer needs the sheet it lives in
      const inSheet = element.closest(".sidebar") !== null;
      if (onSheetChange) onSheetChange(inSheet);

      element.classList.add("tour-highlight");
      highlightRef.current = element;

      const reveal = () => {
        /* On a phone the panel is pinned across the bottom, and centring the
           target in the viewport lands some of them behind it. A bottom
           scroll margin of two panels moves the centre up by one, which
           clears it — and lets the browser do the scrolling, so this still
           works inside the sheet and inside a scrolled column. */
        if (window.matchMedia(PHONE).matches && panelRef.current) {
          element.style.scrollMarginBottom = panelRef.current.offsetHeight * 2 + "px";
        }
        element.scrollIntoView({ block: "center", behavior: "smooth" });
      };

      /* The sheet takes 240ms to come up. Scrolling to something inside it
         before it arrives scrolls to where it is not. */
      if (inSheet) timer = window.setTimeout(reveal, SHEET_MS);
      else reveal();
    });

    return () => {
      window.cancelAnimationFrame(id);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [running, index, step, tasks, onSheetChange]);

  /* While the tour runs the sheet goes under the dimming mask (mobile.css),
     so a highlight inside it is still the only bright thing on the screen. */
  useEffect(() => {
    document.body.classList.toggle("tour-running", running);
    return () => document.body.classList.remove("tour-running");
  }, [running]);

  useEffect(() => {
    if (running || !onSheetChange) return;
    onSheetChange(false);
  }, [running, onSheetChange]);

  /* Opening the first card for the steps that describe one. */
  useEffect(() => {
    if (!running || !step.expand) return;
    const first = tasks.find((task) => task.status !== "cancelled") || tasks[0];
    if (first && !first.expanded) updateTask(first.id, { expanded: true });
  }, [running, index, step, tasks, updateTask]);

  /* ---- starting and stopping ------------------------------------------ */

  const start = useCallback(() => {
    /* The board is empty on a fresh install, and the steps about opening a
       card, editing it and its subtasks need one to point at. So the tour
       makes the card itself rather than everybody getting one. An existing
       board is left alone. */
    /* The id of the card this tour makes, so finish() can take it away
       again. Null when the board already had tasks. */
    seededIdRef.current = null;
    setTasks((list) => {
      if (list.length > 0) return list;
      const demo = db.demoTask();
      seededIdRef.current = demo.id;
      return [demo];
    });
    setSteps(stepsFor(window.matchMedia(PHONE).matches));
    setIndex(0);
    setRunning(true);
  }, []);

  /* The prompt counts as answered the moment it closes, however it closed,
     so the flag is written there rather than only at the last step. It
     merges over what is stored, so a write with an opinion about one field
     leaves the rest of the record alone. */
  const remember = useCallback((extra) => {
    const stored = db.read(db.KEYS.tutorial, null) || {};
    db.write(db.KEYS.tutorial, { seen: true, completed: false, ...stored, ...extra, at: Date.now() });
  }, []);

  /* Taking the demo card away at the end, because the only way to get rid of
     it by hand is to cancel it — which asks for a reason — and then delete it
     from the cancelled column. Two dialogs to dismiss a card you did not ask
     for is a worse first minute than the tour saves.

     It only goes if it is still the card the tour made: a title you changed
     means you took it over, and a pomodoro logged against it means you
     actually used it, and either way it is yours now. */
  const removeDemoTask = useCallback(() => {
    const id = seededIdRef.current;
    seededIdRef.current = null;
    if (id === null) return;

    const demo = tasks.find((task) => task.id === id);
    if (!demo) return;
    if (demo.title !== db.demoTask().title) return;
    if (demo.cyclesUsed > 0) return;

    releaseTask(id, "task-removed");
    setTasks((list) => list.filter((task) => task.id !== id));
  }, [tasks, releaseTask, setTasks]);

  const finish = useCallback(
    (completed) => {
      clearHighlight();
      setRunning(false);
      lastHoleRef.current = "";
      remember({ completed });
      removeDemoTask();
      if (window.location.hash.includes("tour=1")) navigate("board");
    },
    [remember, removeDemoTask]
  );

  /* First visit asks; ?tour=1 from the settings page starts straight away. */
  useEffect(() => {
    if (handledRef.current) return;

    const wanted = params && params.get("tour") === "1";
    const record = db.read(db.KEYS.tutorial, null);

    if (wanted) {
      handledRef.current = true;
      start();
    } else if (!record || record.seen !== true) {
      handledRef.current = true;
      setAsking(true);
    }
  }, [params, start]);

  useEffect(() => {
    const dialog = welcomeRef.current;
    if (!dialog) return;
    if (asking && !dialog.open) {
      dialog.showModal();
      /* showModal() focuses the first button, which paints a focus ring on
         "skip for now" before the keyboard has been touched. Focus belongs
         in the dialog either way, so it goes on the dialog itself. */
      dialog.focus();
    }
    if (!asking && dialog.open) dialog.close();
  }, [asking]);

  /* ---- keyboard -------------------------------------------------------- */

  useEffect(() => {
    if (!running) return undefined;

    function onKey(event) {
      if (event.key === "Escape") finish(false);
      if (event.key === "ArrowRight") goNext();
      if (event.key === "ArrowLeft") goBack();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, finish, goNext, goBack]);

  /* mobile.css shortens the app and the sheet by the panel's height so that
     nothing on the board ends up underneath it. Only this component knows
     that height: the body text changes length from step to step, so it is
     republished on every one of them. */
  useEffect(() => {
    const root = document.documentElement;

    if (running && window.matchMedia(PHONE).matches && panelRef.current) {
      root.style.setProperty("--size-tour-panel", panelRef.current.offsetHeight + "px");
    } else {
      root.style.removeProperty("--size-tour-panel");
    }

    return () => root.style.removeProperty("--size-tour-panel");
  }, [running, index, step]);

  useEffect(() => clearHighlight, []);

  return (
    <>
      <dialog
        className="dialog"
        tabIndex={-1}
        ref={welcomeRef}
        onClose={() => {
          setAsking(false);
          remember();
        }}
      >
        <h2 className="dialog__title">//welcome</h2>
        <p className="dialog__task">first time here?</p>
        <p className="dialog__text">
          madpomo is a task board with a pomodoro timer built into it. it counts how many pomodoros you
          finish, not how many you start. the tour walks through the board, the timer and the report in
          about two minutes.
        </p>
        <p className="dialog__hint">skipping is fine. the tutorial is always in settings, under //help.</p>
        <div className="dialog__actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setAsking(false);
              finish(false);
            }}
          >
            skip for now
          </button>
          <button
            type="button"
            className="btn btn--primary"
            onClick={() => {
              setAsking(false);
              start();
            }}
          >
            show me around
          </button>
        </div>
      </dialog>

      {running ? (
        <>
          <div className="tour-mask" ref={maskRef} aria-hidden="true" />

          <section className="tour" aria-label="tutorial" ref={panelRef}>
            <div className="tour__head">
              <p className="tour__step">step {index + 1} of {steps.length}</p>
              <button
                type="button"
                className="btn btn--icon"
                aria-label="close the tutorial"
                onClick={() => finish(false)}
              >
                x
              </button>
            </div>

            <h2 className="tour__title">{step.title}</h2>
            <p className="tour__body">{step.body}</p>

            <div className="tour__progress">
              <div
                className="tour__progress-value"
                style={{ width: Math.round(((index + 1) / steps.length) * 100) + "%" }}
              />
            </div>

            <div className="tour__actions">
              <button type="button" className="btn" disabled={index === 0} onClick={goBack}>
                back
              </button>
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => (index === steps.length - 1 ? finish(true) : goNext())}
              >
                {index === steps.length - 1 ? "done" : "next"}
              </button>
            </div>
          </section>
        </>
      ) : null}
    </>
  );
}
