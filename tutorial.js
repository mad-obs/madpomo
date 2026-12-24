/* ==========================================================================
   madpomo — the guided tour (board page only)

   Two pieces:
     1. a first-run prompt that offers the tour or lets it be skipped
     2. the tour itself: a panel that walks through the app one step at a
        time and outlines the real element each step is about

   It never runs twice on its own. Once the prompt has been answered, the
   only ways back in are the button on the settings page (which sends you
   here with ?tour=1) and "show again" next to it.
   ========================================================================== */

(function () {
  const panel = document.getElementById("tour");
  const welcome = document.getElementById("welcome-dialog");
  if (!panel || !welcome) return;

  const titleEl = document.getElementById("tour-title");
  const bodyEl = document.getElementById("tour-body");
  const stepEl = document.getElementById("tour-step");
  const progressEl = document.getElementById("tour-progress");
  const backBtn = document.getElementById("tour-back");
  const nextBtn = document.getElementById("tour-next");
  const closeBtn = document.getElementById("tour-close");

  /* Opens the first card, for the steps that talk about what is inside one. */
  function expandFirstCard() {
    const card = document.querySelector(".task[data-id]");
    if (!card) return;
    const toggle = card.querySelector(".task__toggle");
    if (toggle && !toggle.checked) {
      toggle.checked = true;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  const desktopSteps = [
    {
      title: "welcome to madpomo",
      body: "This is two things in one: a board for what you have to do, and a pomodoro timer for actually doing it. The tour covers both, takes about a minute, and you can leave at any point."
    },
    {
      title: "adding a task",
      body: "The + button on a column adds a task straight into it. Type a title and press Enter to keep it, Escape to throw it away. Every column except completed and cancelled has one.",
      target: "#add-todo-btn"
    },
    {
      title: "opening a card",
      body: "Click a card's title bar to open it, and the _ button to close it again. Open or closed is remembered per card, so the board looks the way you left it when you come back.",
      target: ".task[data-id]",
      before: expandFirstCard
    },
    {
      title: "everything is editable",
      body: "Click the due date to pick one, the description to rewrite it, the title to rename it. Every edit saves when you click away, and Escape puts the old text back. There is no save button anywhere in this app.",
      target: ".task__due",
      before: expandFirstCard
    },
    {
      title: "focus starts the clock",
      body: "Focus is the button that begins a pomodoro for that task. It moves the task to in progress, names it as the current task in the sidebar, and starts the countdown at whatever focus length you have set.",
      target: '.task__footer [data-action="focus"]',
      before: expandFirstCard
    },
    {
      title: "the timer",
      body: "Start runs the clock and pauses it, in a pomodoro and in a break. Break ends the pomodoro early. During a break that button skips to the next pomodoro. Reset puts the clock back to the start of whatever phase you are in. The clock keeps running while you move around the app.",
      target: ".timer"
    },
    {
      title: "what counts as finished",
      body: "A pomodoro counts when the clock reaches 00:00. Take a break early, hit reset, or leave the app closed past the end, and it is logged as started but not finished. If you finish the task first, the report leaves that pomodoro out of the percentage, because the work was done. The share you do reach 00:00 on is your follow-through.",
      target: "#clock"
    },
    {
      title: "search",
      body: "Search filters cards by title, description and subtask text as you type. The column counts follow the filter. Three keys work anywhere on the board: / to search, N for a new task, P to start or pause the clock.",
      target: ".search"
    },
    {
      title: "the report",
      body: "The report turns that log into something readable: follow-through, pauses per pomodoro, total focus time, a row per task, and a four-week trend. Switch between the last 7 days, 30 days, or everything.",
      target: ".history__report"
    },
    {
      title: "your data stays here",
      body: "There is no account and no server. Everything you type stays on this device. If you use madpomo in a browser, clearing the browser data clears it too. Export in settings writes a copy you can keep, and import reads it back. Go start a pomodoro."
    }
  ];

  /* A phone is not the desktop layout at a smaller size. The sidebar is a
     sheet, the columns are swiped, the header links are a tab
     bar, and a card is moved by tapping a column rather than dragging it. Six
     of the desktop steps describe something that is not on the screen, and
     five phone-only things had nobody to explain them, so the phone gets its
     own list rather than the same one with the nouns swapped. */
  const mobileSteps = [
    {
      title: "welcome to madpomo",
      body: "This is two things in one: a board for what you have to do, and a pomodoro timer for actually doing it. The tour covers both, takes about a minute, and you can leave at any point."
    },
    {
      title: "four tabs",
      body: "The board, the report, settings, and what this app is. They stay down here wherever you go, and the clock keeps running whichever one you are on.",
      target: ".tabbar"
    },
    {
      title: "swipe between columns",
      body: "The board is wider than the screen, so swipe sideways to get between to do, in progress, completed and cancelled. These chips name every column and count what is in it. Tap one to jump straight there instead of swiping.",
      target: ".pager"
    },
    {
      title: "adding a task",
      body: "The + button on a column adds a task straight into it. Type a title and press enter to keep it. Every column except completed and cancelled has one.",
      target: "#add-todo-btn"
    },
    {
      title: "opening a card",
      body: "Tap a card's title bar to open it, and the _ button to close it again. Open or closed is remembered per card, so the board looks the way you left it when you come back.",
      target: ".task[data-id]",
      before: expandFirstCard
    },
    {
      title: "everything is editable",
      body: "Tap the due date to pick one, the description to rewrite it, the title to rename it. Every edit saves when you tap away. There is no save button anywhere in this app.",
      target: ".task__due",
      before: expandFirstCard
    },
    {
      title: "focus starts the clock",
      body: "Focus is the button that begins a pomodoro for that task. It moves the task to in progress, names it as the current task, and starts the countdown at whatever focus length you have set.",
      target: '.task__footer [data-action="focus"]',
      before: expandFirstCard
    },
    {
      title: "moving a card",
      body: "A column you have to swipe to is a column you cannot drag onto, so an open card carries a move to row: one tap per column. To reorder a card inside its own column, drag it by the :: grip in its title bar. Dragging anywhere else scrolls the column.",
      target: ".task__move",
      before: expandFirstCard
    },
    {
      title: "the timer bar",
      body: "The clock, the phase, the task you are on, and one start button. It is on every screen, so the timer is never a tab away. Tap the left of it to open the panel with break, reset and the noise.",
      target: ".nowbar"
    },
    {
      title: "what counts as finished",
      body: "A pomodoro counts when the clock reaches 00:00. Take a break early, hit reset, or leave the app closed past the end, and it is logged as started but not finished. If you finish the task first, the report leaves that pomodoro out of the percentage, because the work was done. The share you do reach 00:00 on is your follow-through.",
      target: "#clock"
    },
    {
      title: "your data stays here",
      body: "If you opened madpomo in a browser, its menu can add it to your home screen. It then opens like any other app, with no network needed. There is no account and no server, so everything you type stays on this device. Clearing the browser data clears it, and export in settings writes a copy you can keep. Go start a pomodoro."
    }
  ];

  /* Which list the tour walks is decided in start(), not here, so a phone
     held sideways at load does not pin the wrong one for the session. */
  let steps = desktopSteps;

  let index = 0;
  let highlighted = null;

  /* --------------------------------------------------------------------------
     The tour on a phone

     Four of the steps point at the timer, the clock or the 7-day history —
     all of which live in the sidebar, and the sidebar on a phone is a bottom
     sheet that is closed until something opens it. So the tour opens it for
     those steps and closes it again for the rest, and `tour-running` on the
     body lets mobile.css drop the sheet under the dimming mask while this is
     going on, so the spotlight still means something inside it.
     -------------------------------------------------------------------------- */

  const phone = window.matchMedia("(max-width: 900px)");

  function targetFor(step) {
    return step.target;
  }

  /* Returns whether this step's element is inside the sheet, which the
     caller needs: the sheet takes 240ms to come up, and scrolling to
     something inside it before it arrives scrolls to where it is not. */
  function syncSheet(target) {
    if (!phone.matches) return false;

    const el = target ? document.querySelector(target) : null;
    const inSheet = el !== null && el.closest(".sidebar") !== null;
    const scrim = document.getElementById("sheet-scrim");

    document.body.classList.toggle("sheet-open", inSheet);
    if (scrim) scrim.hidden = !inSheet;

    return inSheet;
  }

  // the sheet's transition in mobile.css, plus a frame
  const SHEET_MS = 260;

  /* mobile.css shortens the app and the sheet by the panel's height so that
     nothing on the board ends up underneath it. Only this file can know that
     height: the body text changes length from step to step, so it is measured
     and published after every one of them. */
  function publishPanelHeight() {
    document.documentElement.style.setProperty(
      "--size-tour-panel",
      panel.offsetHeight + "px"
    );
  }

  function forgetPanelHeight() {
    document.documentElement.style.removeProperty("--size-tour-panel");
  }

  function clearHighlight() {
    if (highlighted) highlighted.classList.remove("tour-highlight");
    highlighted = null;
  }

  /* --------------------------------------------------------------------------
     The dim. One fixed overlay with a rectangular hole cut out of it over the
     element the current step is about. The hole follows the element while the
     page scrolls, so it is repainted every frame rather than wired to events.
     -------------------------------------------------------------------------- */

  const mask = document.getElementById("tour-mask");
  const HOLE_PADDING = 6;
  let frameId = null;
  let lastHole = "";

  function paintMask() {
    if (!highlighted) {
      if (lastHole !== "none") {
        mask.style.clipPath = "none";
        lastHole = "none";
      }
      return;
    }

    const box = highlighted.getBoundingClientRect();
    const left = Math.max(0, box.left - HOLE_PADDING);
    const top = Math.max(0, box.top - HOLE_PADDING);
    const right = Math.min(window.innerWidth, box.right + HOLE_PADDING);
    const bottom = Math.min(window.innerHeight, box.bottom + HOLE_PADDING);

    const key = [left, top, right, bottom].join();
    if (key === lastHole) return;
    lastHole = key;

    // Outer rectangle, then back in along a seam to cut the inner one out.
    mask.style.clipPath =
      "polygon(0 0, 0 100%, " + left + "px 100%, " +
      left + "px " + top + "px, " + right + "px " + top + "px, " +
      right + "px " + bottom + "px, " + left + "px " + bottom + "px, " +
      left + "px 100%, 100% 100%, 100% 0)";
  }

  function watchMask() {
    paintMask();
    frameId = window.requestAnimationFrame(watchMask);
  }

  function stopMask() {
    if (frameId !== null) window.cancelAnimationFrame(frameId);
    frameId = null;
    mask.hidden = true;
    mask.style.clipPath = "none";
    lastHole = "";
  }

  function show(i) {
    index = Math.min(Math.max(i, 0), steps.length - 1);
    const step = steps[index];

    clearHighlight();
    lastHole = "";
    if (step.before) step.before();

    titleEl.textContent = step.title;
    bodyEl.textContent = step.body;
    stepEl.textContent = "step " + (index + 1) + " of " + steps.length;
    progressEl.style.width = Math.round(((index + 1) / steps.length) * 100) + "%";

    backBtn.disabled = index === 0;
    const last = index === steps.length - 1;
    nextBtn.dataset.i18n = last ? "tour: done" : "";
    nextBtn.textContent = last ? "done" : "next";

    const target = targetFor(step);
    const inSheet = syncSheet(target);

    if (target) {
      const el = document.querySelector(target);
      if (el) {
        el.classList.add("tour-highlight");
        highlighted = el;

        /* Plain centring, on a phone as much as anywhere. The app and the
           sheet are already shortened by the panel's height, so the box this
           centres in is the box that is actually visible. An earlier version
           added a bottom scroll margin to push the target up past the panel,
           which over-scrolled once that was no longer needed: the margin was
           taller than a short column's whole scroll range, so the target went
           off the top instead of landing in the middle. */
        const reveal = function () {
          el.scrollIntoView({ block: "center", behavior: "smooth" });
        };

        if (inSheet) window.setTimeout(reveal, SHEET_MS);
        else reveal();
      }
    }
  }

  /* Wrapped rather than folded into show(), because the measurement has to
     happen after the step's text is in the DOM and after the layout it
     causes — and because every caller of show() needs it. */
  const showStep = function (i) {
    show(i);
    if (phone.matches) publishPanelHeight();
  };

  /* The board is empty on a fresh install, and the steps about opening a
     card, editing it and its subtasks need one to point at. So the tour makes
     the card itself rather than everybody getting one. An existing board is
     left alone: whatever is already there is what the steps point at. */
  /* The id of the card this tour made, so finish() can take it away again.
     Null when the board already had tasks and nothing was seeded. */
  let seededId = null;

  function seedDemoTask() {
    if (MP.tasks.length > 0) return;

    const demo = MP.normalizeTask(MP.demoTask());
    MP.tasks.push(demo);
    seededId = demo.id;
    MP.nextTaskId = demo.id + 1;
    MP.saveTasks();
    MP.dataChanged(); // app.js redraws the board on this
  }

  /* Taking the demo card away at the end, because the only way to get rid of
     it by hand is to cancel it — which asks for a reason — and then delete it
     from the cancelled column. Two dialogs to dismiss a card you did not ask
     for is a worse first minute than the tour saves.

     It only goes if it is still the card the tour made: a title you changed
     means you took it over, and a pomodoro logged against it means you
     actually used it, and either way it is yours now. */
  function removeDemoTask() {
    if (seededId === null) return;

    const demo = MP.tasks.filter(function (task) {
      return task.id === seededId;
    })[0];

    seededId = null;
    if (!demo) return;
    if (demo.title !== MP.demoTask().title) return;
    if (demo.cyclesUsed > 0) return;

    // it cannot stay the clock's current task once it is gone
    if (MP.timer) MP.timer.taskRemoved(demo.id);

    // in place: app.js draws and saves this same array
    MP.tasks.splice(MP.tasks.indexOf(demo), 1);
    MP.saveTasks();
    MP.dataChanged();
  }

  function start() {
    steps = phone.matches ? mobileSteps : desktopSteps;
    seedDemoTask();
    document.body.classList.add("tour-running");
    panel.hidden = false;
    mask.hidden = false;
    showStep(0);
    if (frameId === null) watchMask();
    nextBtn.focus();
  }

  /* The window was made wider or narrower halfway: the other list, at the same
     step if it has one. */
  phone.addEventListener("change", function () {
    if (panel.hidden) return;
    const title = steps[index].title;
    steps = phone.matches ? mobileSteps : desktopSteps;
    if (!phone.matches) {
      forgetPanelHeight();
      document.body.classList.remove("sheet-open");
    }
    showStep(Math.max(0, steps.findIndex(function (step) { return step.title === title; })));
  });

  /* The prompt is answered the moment it closes, however it closed, so the
     flag is written there and not only when the tour reaches the last step.
     It merges over what is already stored, so a write that only has an
     opinion about one field leaves the rest of the record alone. */
  function remember(extra) {
    const stored = MP.read(MP.KEYS.tutorial, null) || {};
    MP.write(
      MP.KEYS.tutorial,
      Object.assign({ seen: true, completed: false }, stored, extra || {}, { at: Date.now() })
    );
  }

  function finish(completed) {
    clearHighlight();
    stopMask();
    panel.hidden = true;

    document.body.classList.remove("tour-running");
    forgetPanelHeight();
    syncSheet(null);
    removeDemoTask();
    remember({ completed: completed });

    // Drop ?tour=1 so a reload does not start the tour over again.
    if (window.location.search.indexOf("tour=1") !== -1) {
      window.history.replaceState({}, "", window.location.pathname);
    }
  }

  nextBtn.addEventListener("click", function () {
    if (index === steps.length - 1) finish(true);
    else showStep(index + 1);
  });

  backBtn.addEventListener("click", function () {
    showStep(index - 1);
  });

  closeBtn.addEventListener("click", function () {
    finish(false);
  });

  document.addEventListener("keydown", function (event) {
    if (panel.hidden) return;
    // that Escape, or that arrow, was for the field being typed in
    if (event.defaultPrevented || event.target.closest("input, textarea, select")) return;
    if (event.key === "Escape") finish(false);
    if (event.key === "ArrowRight" && index < steps.length - 1) showStep(index + 1);
    if (event.key === "ArrowLeft") showStep(index - 1);
  });

  /* ---- first run ---- */

  const firstQuestion = document.getElementById("welcome-first");
  const notifyQuestion = document.getElementById("welcome-notify");

  /* What the welcome window leads to, held while it asks about notifications.
     Null on the welcome itself. */
  let afterNotify = null;

  /* Fires for every button, for Escape, and for any other way the dialog
     closes, so the prompt is never asked twice once it has been seen. */
  welcome.addEventListener("close", function () {
    remember();
    // Escape on the question is a "not now", and still gives the tour
    if (afterNotify !== null) leaveWelcome(afterNotify);
  });

  function leaveWelcome(choice) {
    afterNotify = null;
    if (welcome.open) welcome.close();
    if (choice === "tour") start();
    else finish(false);
  }

  /* The one time notifications are offered: the sound is off at every launch,
     so without them the end of a session is easy to miss. Not asked when the
     answer is already known. */
  function answerWelcome(choice) {
    const open = !MP.settings.desktopNotifications && MP.canNotify() && Notification.permission !== "denied";
    if (!open) {
      leaveWelcome(choice);
      return;
    }

    afterNotify = choice;
    firstQuestion.hidden = true;
    notifyQuestion.hidden = false;
    welcome.focus();   // the button that had it is gone
  }

  document.getElementById("welcome-start").addEventListener("click", function () {
    answerWelcome("tour");
  });

  document.getElementById("welcome-skip").addEventListener("click", function () {
    answerWelcome("skip");
  });

  document.getElementById("notify-skip").addEventListener("click", function () {
    leaveWelcome(afterNotify);
  });

  /* The tour does not wait for the answer: a browser's question can stay open
     for as long as nobody touches it. */
  document.getElementById("notify-on").addEventListener("click", function () {
    MP.askToNotify().then(function (answer) {
      if (answer === "granted") {
        MP.settings.desktopNotifications = true;
        MP.saveSettings();
      }
      if (answer === "denied") MP.notice({ text: MP.NOTIFICATIONS_BLOCKED });
    });
    leaveWelcome(afterNotify);
  });

  const record = MP.read(MP.KEYS.tutorial, null);
  const asked = record !== null && record.seen === true;

  if (window.location.search.indexOf("tour=1") !== -1) {
    start();
  } else if (!asked) {
    welcome.showModal();
    /* showModal() focuses the first button on its own, which paints a focus
       ring on "skip for now" before anyone has touched the keyboard. Focus
       belongs in the dialog either way, so it goes on the dialog itself. */
    welcome.focus();
  }
})();
