/* ==========================================================================
   madpomo — the shared page shell

   Everything that is on every page and is not the timer: the header date,
   the //task overview counts, the //last 7D heatmap, and the messages in the
   corner. Runs on the board, the report, the settings page and the about page.
   ========================================================================== */

(function () {
  const dateEl = document.getElementById("header-date");
  const statToday = document.getElementById("stat-today");
  const statWeek = document.getElementById("stat-week");
  const statMonth = document.getElementById("stat-month");
  const statCancelled = document.getElementById("stat-cancelled");
  const historyRows = document.getElementById("history-rows");

  // A row of 100 cells would break the sidebar; the count still tells the truth.
  const MAX_CELLS = 24;

  function renderDate() {
    if (!dateEl) return;
    dateEl.textContent = MP.formatHeaderDate(new Date());
  }

  function renderOverview() {
    if (!statToday) return;
    const counts = MP.taskOverview(MP.tasks);
    statToday.textContent = counts.today;
    statWeek.textContent = counts.week;
    statMonth.textContent = counts.month;
    statCancelled.textContent = counts.cancelled;
  }

  function renderHistory() {
    if (!historyRows) return;

    const days = MP.pomodorosPerDay(MP.loadSessions(), 7);

    historyRows.innerHTML = days.map(function (day) {
      const cells = new Array(Math.min(day.count, MAX_CELLS))
        .fill('<div class="history__cell"></div>')
        .join("");

      return `
        <div class="history__row${day.isToday ? " history__row--today" : ""}">
          <p class="history__day">${day.label}</p>
          <div class="history__cells">${cells}</div>
          <p class="history__count">${day.count}</p>
        </div>
      `;
    }).join("");
  }

  function refresh() {
    renderDate();
    renderOverview();
    renderHistory();
  }

  /* The board and the report in the header. The other three pages have both
     links in their HTML; about.html is a page of its own words and gets them
     here. */
  const settingsLink = document.querySelector('.header__link[href="settings.html"]');
  if (settingsLink && !document.querySelector('.header__link[href="report.html"]')) {
    settingsLink.insertAdjacentHTML("beforebegin",
      '<a href="index.html" class="header__link">board</a>' +
      '<span class="header__sep" aria-hidden="true">|</span>' +
      '<a href="report.html" class="header__link">report</a>' +
      '<span class="header__sep" aria-hidden="true">|</span>');

    const here = document.querySelector('.tabbar__item[aria-current="page"]');
    const link = here && document.querySelector('.header__link[href="' + here.getAttribute("href") + '"]');
    if (link) {
      link.classList.add("header__link--active");
      link.setAttribute("aria-current", "page");
    }
  }

  MP.onDataChanged(refresh);
  refresh();

  /* --------------------------------------------------------------------------
     Messages in the corner

     One at a time, for three things: a change that could not be saved, a
     pomodoro that ended while the app was closed, and undo. Made here rather
     than in the four HTML files. The box is on the page from the start,
     empty, because a screen reader only announces text that is added to a
     region it already knows about.
     -------------------------------------------------------------------------- */

  const UNDO_MS = 10000;

  const box = document.createElement("div");
  box.className = "notice";
  box.setAttribute("role", "status");
  document.body.appendChild(box);

  let shown = null;
  let hideTimer = null;

  function makeButton(label, className, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  function hide() {
    clearTimeout(hideTimer);
    box.textContent = "";
    shown = null;
  }

  /* An undo that vanished under the pointer, or under the keyboard, would be
     worse than none, so the countdown stops while either is on it. */
  function countDown() {
    clearTimeout(hideTimer);
    if (!shown || !shown.undo) return;
    if (box.matches(":hover") || box.contains(document.activeElement)) return;
    hideTimer = setTimeout(hide, UNDO_MS);
  }

  function runUndo() {
    const undo = shown && shown.undo;
    hide();
    if (undo) undo();
  }

  MP.notice = function (message) {
    // a failed save outranks everything: it stays until a save works
    if (shown && shown.failedSave && !message.failedSave) return;

    clearTimeout(hideTimer);
    shown = message;

    const text = document.createElement("p");
    text.className = "notice__text";
    text.textContent = message.text;

    const content = [text];
    if (message.undo) content.push(makeButton("undo", "btn", runUndo));
    if (message.failedSave) content.push(makeButton("export", "btn btn--primary", MP.exportData));

    const close = makeButton("x", "btn btn--icon", hide);
    close.setAttribute("aria-label", "dismiss");
    content.push(close);

    box.replaceChildren.apply(box, content);
    countDown();
  };

  MP.hideUndo = function () {
    if (shown && shown.undo) hide();
  };

  ["pointerenter", "focusin"].forEach(function (name) {
    box.addEventListener(name, function () { clearTimeout(hideTimer); });
  });
  ["pointerleave", "focusout"].forEach(function (name) {
    box.addEventListener(name, function () { setTimeout(countDown, 0); });
  });

  document.addEventListener("keydown", function (event) {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== "z") return;
    if (!shown || !shown.undo) return;
    if (event.target.closest && event.target.closest("input, textarea")) return;
    event.preventDefault();
    runUndo();
  });

  /* The clock saves itself every second, so a dismissed message would be back
     a second later. It only returns for a change the user made. */
  function saveFailed(key) {
    if (shown && shown.failedSave) return;
    if (key === MP.KEYS.timer && saveFailed.said) return;
    saveFailed.said = true;

    MP.notice({
      failedSave: true,
      text: "your last change was not saved. the storage on this device is full or blocked. export a copy so you do not lose it."
    });
  }

  MP.onSaveResult = function (key, saved) {
    if (!saved) {
      saveFailed(key);
    } else if (Object.keys(MP.unsaved).length === 0) {
      saveFailed.said = false;
      if (shown && shown.failedSave) hide();
    }
  };

  // what the storage and the timer had to say while the page was loading
  Object.keys(MP.unsaved).forEach(saveFailed);
  MP.waitingNotices.splice(0).forEach(function (message) { MP.notice(message); });

  // The header clock shows seconds, so it has to redraw every second.
  setInterval(renderDate, 1000);
})();
