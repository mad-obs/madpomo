/* ==========================================================================
   madpomo — the board (index.html only)

   Owns the task cards: rendering, editing, status changes, search and
   drag-and-drop. The task array itself lives in MP.tasks (storage.js) because
   the timer needs to read titles out of it too.
   ========================================================================== */

(function () {
  const tasks = MP.tasks;

  const board = document.getElementById("board");

  const searchInput = document.getElementById("search-input");

  const cancelDialog = document.getElementById("cancel-dialog");
  const cancelDialogTask = document.getElementById("cancel-dialog-task");
  const cancelReasonInput = document.getElementById("cancel-reason");
  const deleteDialog = document.getElementById("delete-dialog");
  const deleteDialogTask = document.getElementById("delete-dialog-task");
  const deleteColumnDialog = document.getElementById("delete-column-dialog");
  const deleteColumnName = document.getElementById("delete-column-dialog-name");
  const deleteColumnHint = document.getElementById("delete-column-dialog-hint");

  let justSavedEdit = false;
  let searchTerm = "";
  let pendingCancelId = null;
  let pendingCancelBefore;
  let pendingDeleteId = null;
  let pendingColumnId = null;

  /* Text typed by the user goes back into the page as HTML, so it has to be
     escaped — otherwise a single "<" in a note breaks the card. */
  function esc(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function findTask(id) {
    return tasks.find(function (task) {
      return task.id === id;
    });
  }

  /* Compared as text, not built into a selector: a column id comes out of a
     backup file, and a quote in one would break the selector. */
  function columnFor(status) {
    return Array.from(board.querySelectorAll(".column")).find(function (column) {
      return column.dataset.status === status;
    }) || null;
  }

  /* --------------------------------------------------------------------------
     Keyboard focus

     The cards are redrawn after every change, which would drop the keyboard
     at the top of the page each time. A control on a card is remembered by
     what it is (task, action, subtask) and focused again once it is redrawn.
     -------------------------------------------------------------------------- */

  function focusKey(element) {
    const control = element && element.closest ? element.closest("[data-task-id][data-action]") : null;
    if (!control || !board.contains(control)) return null;
    return {
      taskId: control.dataset.taskId,
      action: control.dataset.action,
      index: control.dataset.subtaskIndex,
      status: control.dataset.status,
      byKeyboard: element.matches(":focus-visible")
    };
  }

  function focusByKey(key) {
    if (!key) return;
    const controls = Array.from(board.querySelectorAll('[data-task-id="' + key.taskId + '"][data-action]'));

    const same = controls.find(function (control) {
      return control.dataset.action === key.action &&
        control.dataset.subtaskIndex === key.index &&
        control.dataset.status === key.status;
    });

    /* The button can be gone: finish on a finished task. A keyboard user then
       stays on the same card. After a mouse or a finger nothing should move,
       and scrolling to the card would slide a phone to another column. */
    if (key.byKeyboard === false) {
      if (same) same.focus({ preventScroll: true });
      return;
    }
    const target = same || controls[0];
    if (target) target.focus();
  }

  /* --------------------------------------------------------------------------
     Due dates: stored as an ISO string (what <input type="datetime-local">
     gives us), shown in the project's own format.
     -------------------------------------------------------------------------- */

  function dueDateText(task) {
    if (!task.dueDate) return "not set";
    const parsed = new Date(task.dueDate);
    if (isNaN(parsed.getTime())) return task.dueDate; // free text from an old save
    return MP.formatDate(parsed) + " | " + MP.formatTime(parsed);
  }

  function dueDateInputValue(task) {
    const parsed = new Date(task.dueDate);
    if (!task.dueDate || isNaN(parsed.getTime())) return "";
    return parsed.getFullYear() + "-" + MP.pad2(parsed.getMonth() + 1) + "-" + MP.pad2(parsed.getDate()) +
      "T" + MP.pad2(parsed.getHours()) + ":" + MP.pad2(parsed.getMinutes());
  }

  /* --------------------------------------------------------------------------
     Status changes — one door in, so the timestamps the report needs are
     always written. Returns what puts the clock back after a finish, if the
     task was the one on it.
     -------------------------------------------------------------------------- */

  function setStatus(task, status, reason) {
    task.status = status;

    if (status === "completed") {
      task.completedAt = Date.now();
      task.cancelledAt = null;
    } else if (status === "cancelled") {
      task.cancelledAt = Date.now();
      task.completedAt = null;
      if (reason !== undefined) task.cancelReason = reason;
    } else {
      task.completedAt = null;
      task.cancelledAt = null;
    }

    if ((status === "completed" || status === "cancelled") && MP.timer) {
      if (status === "completed") return MP.timer.taskFinished(task.id);
      MP.timer.taskRemoved(task.id);
    }
    return null;
  }

  /* Finishing is one click and stops the clock, so it can be taken back. */
  function finishTask(task) {
    const before = { status: task.status, completedAt: task.completedAt, cancelledAt: task.cancelledAt };

    const undoClock = setStatus(task, "completed");

    MP.notice({
      text: "task finished.",
      undo: function () {
        const current = findTask(task.id);
        if (!current) return;
        Object.assign(current, before);
        if (undoClock) undoClock();
        renderTasks();
        focusByKey({ taskId: String(task.id), action: "finish" });
      }
    });
  }

  /* --------------------------------------------------------------------------
     Render
     -------------------------------------------------------------------------- */

  /* From the list on an open card, or the chips on a phone. The same rules as
     dragging: cancelled is the one move that has to ask why, and completed
     offers an undo. */
  function moveTo(task, status) {
    if (status === "cancelled") {
      openCancelDialog(task);
      return;
    }
    if (status === "completed") finishTask(task);
    else setStatus(task, status);
    renderTasks();
  }

  function matchesSearch(task) {
    if (searchTerm === "") return true;

    const haystack = [task.title, task.notes]
      .concat(task.subtasks.map(function (subtask) { return subtask.text; }))
      .join(" ")
      .toLowerCase();

    return haystack.indexOf(searchTerm) !== -1;
  }

  const STATE_LABELS = { focus: "//in focus", paused: "//paused", break: "//break" };

  /* The two lines of a card that change while nobody touches it: what the
     clock is doing with the task, and its due date turning late. Written in
     place, because a redraw would close an open list and has to wait for
     whoever is typing. */
  function setLine(card, className, text, before) {
    let line = card.querySelector("." + className);
    if (text === null) {
      if (line) line.remove();
      return null;
    }
    if (!line) {
      line = document.createElement("p");
      line.className = className;
      before.before(line);
    }
    // compared with what was written and not with the page: i18n.js translates it
    if (line.dataset.text !== text) {
      line.dataset.text = text;
      line.textContent = text;
    }
    return line;
  }

  function updateCard(card, task) {
    const state = MP.timer !== null && MP.timer.currentTaskId() === task.id ? MP.timer.taskState() : null;
    card.classList.toggle("task--running", state === "focus");
    setLine(card, "task__state", state === null ? null : STATE_LABELS[state], card.querySelector(".task__head"));

    const due = MP.deadline(task, Date.now());
    const line = setLine(card, "task__deadline", due === null ? null : due.text, card.querySelector(".task__body"));
    const late = due !== null && due.late;
    if (line) line.classList.toggle("task__deadline--late", late);

    // the same date on an open card. Not there while it is being edited
    const open = card.querySelector(".task__due");
    if (!open) return;
    const text = (late ? "late: " : "due date: ") + dueDateText(task);
    if (open.dataset.text !== text) {
      open.dataset.text = text;
      open.textContent = text;
    }
    open.classList.toggle("task__due--late", late);
  }

  function updateCards() {
    if (draggedElement !== null) return;
    board.querySelectorAll(".task[data-id]").forEach(function (card) {
      const task = findTask(Number(card.dataset.id));
      if (task) updateCard(card, task);
    });
  }

  function createTaskCardHTML(task) {
    /* data-app-text: these words are the app's, so i18n.js may translate them */
    const notesText = task.notes === "" ? "add your task description here..." : task.notes;
    const notesAttr = task.notes === "" ? "data-app-text" : "";
    const expandedAttr = task.expanded ? "checked" : "";
    const isCurrent = MP.timer !== null && MP.timer.currentTaskId() === task.id;
    const focusDisabledAttr = isCurrent ? "disabled" : "";
    const done = task.status === "completed" || task.status === "cancelled";

    const subtasksHTML = task.subtasks.map(function (subtask, index) {
      return `
        <li class="checklist__item">
          <button type="button" class="text-btn checklist__item-box" role="checkbox" aria-checked="${subtask.done}" aria-label="${esc(subtask.text)}" data-no-i18n data-task-id="${task.id}" data-subtask-index="${index}" data-action="toggle-subtask">${subtask.done ? "[x]" : "[ ]"}</button>
          <button type="button" class="text-btn checklist__item-label" data-task-id="${task.id}" data-subtask-index="${index}" data-action="edit-subtask">${esc(subtask.text)}</button>
          <button type="button" class="text-btn subtask__delete" aria-label="delete subtask" data-task-id="${task.id}" data-subtask-index="${index}" data-action="delete-subtask">x</button>
        </li>
      `;
    }).join("");

    const reasonHTML = task.status === "cancelled" && task.cancelReason
      ? `<p class="task__reason">cancelled: ${esc(task.cancelReason)}</p>`
      : "";

    const cyclesHTML = task.cyclesUsed > 0
      ? `<p class="task__cycles">${task.cyclesUsed} pomodoro${task.cyclesUsed === 1 ? "" : "s"} done</p>`
      : "";

    /* The red slot is always the last button: "cancel" everywhere, except in
       the cancelled column where the only thing left to do is delete. */
    const redButton = task.status === "cancelled"
      ? `<button type="button" class="btn btn--outline-danger" data-task-id="${task.id}" data-action="delete">delete</button>`
      : `<button type="button" class="btn btn--outline-danger" data-task-id="${task.id}" data-action="cancel">cancel</button>`;

    /* Phone only (mobile.css hides it above 900px). A column you have to
       swipe to cannot be dragged onto, so moving a card across the board is a
       tap on the column you want. Cancelling still goes through its dialog,
       since the report wants a reason. */
    const moveHTML = MP.columns
      .filter(function (column) { return column.id !== task.status; })
      .map(function (column) {
        return (
          '<button type="button" class="btn task__move-chip" data-task-id="' + task.id +
          '" data-action="move" data-status="' + esc(column.id) + '">' + esc(column.name) + "</button>"
        );
      })
      .join("");

    const moveSectionHTML = `
      <div class="task__move">
        <p class="task__move-label">move to</p>
        <div class="task__move-chips">${moveHTML}</div>
      </div>
    `;

    /* The same on a desktop, as a list. */
    const columnHTML = `
      <label class="task__column">
        <span class="task__column-label">column</span>
        <select class="task__column-select" data-task-id="${task.id}" data-action="column">${MP.columns.map(function (column) {
          return (
            '<option class="task__column-option" value="' + esc(column.id) + '" data-status="' + esc(column.id) + '"' +
            (column.id === task.status ? " selected" : "") + ">" + esc(column.name) + "</option>"
          );
        }).join("")}</select>
      </label>
    `;

    const footerHTML = done
      ? `
        <div class="task__footer">
          <button type="button" class="btn" data-task-id="${task.id}" data-action="reopen">reopen</button>
          ${redButton}
        </div>
      `
      : `
        <div class="task__footer">
          <button type="button" class="btn btn--primary" data-task-id="${task.id}" data-action="focus" ${focusDisabledAttr}>focus</button>
          <button type="button" class="btn" data-task-id="${task.id}" data-action="finish">finish</button>
          ${redButton}
        </div>
      `;

    return `
      <div class="task" data-id="${task.id}">
        <input type="checkbox" id="task-${task.id}-toggle" class="task__toggle" hidden data-task-id="${task.id}" ${expandedAttr}>
        <div class="task__head">
          <button type="button" class="text-btn task__head-label" data-task-id="${task.id}" data-action="edit-title" aria-expanded="${task.expanded}">${esc(task.title)}</button>
          <!-- phone only: the one spot on the card whose drags move it
               instead of scrolling the column (mobile.css) -->
          <span class="task__grip" data-grip aria-hidden="true">::</span>
          <div class="task__actions">
            <button type="button" class="btn btn--icon btn--minimize" data-task-id="${task.id}" data-action="collapse" aria-label="minimize task">_</button>
          </div>
        </div>
        <div class="task__body">
          <button type="button" class="text-btn task__due${task.dueDate ? "" : " task__due--empty"}" data-task-id="${task.id}" data-action="edit-due"></button>
          ${reasonHTML}
          <!-- not a <button>: text inside one cannot be selected, and people
               copy out of their notes -->
          <p class="task__notes" role="button" tabindex="0" ${notesAttr} data-task-id="${task.id}" data-action="edit-notes">${esc(notesText)}</p>
          <ul class="checklist">
              ${subtasksHTML}
              <li class="checklist__item checklist__item--ghost" data-task-id="${task.id}">
                <button type="button" class="text-btn checklist__item-label" data-app-text data-task-id="${task.id}" data-action="add-subtask">+ add subtask</button>
              </li>
          </ul>
          ${cyclesHTML}
          ${moveSectionHTML}
          ${columnHTML}
          ${footerHTML}
        </div>
      </div>
    `;
  }

  /* The id doubles as the add button's id, so the built-in columns keep the
     ids the tutorial points at (#add-todo-btn, #add-in-progress-btn). */
  function createColumnHTML(column) {
    const tools = [];

    if (column.kind === "open") {
      tools.push(
        '<button type="button" class="btn btn--icon" aria-label="add task" ' +
        'id="add-' + esc(column.id) + '-btn" data-action="add-task">+</button>'
      );
    }

    if (!column.fixed) {
      tools.push(
        '<button type="button" class="btn btn--icon" aria-label="delete column" ' +
        'data-action="delete-column">x</button>'
      );
    }

    /* A column you added is renamed by a click on its name. It looks the same. */
    const name = column.fixed
      ? esc(column.name)
      : '<button type="button" class="text-btn column__rename" title="rename column: ' + esc(column.name) + '" data-action="rename-column">' +
        '<span data-no-i18n>' + esc(column.name) + '</span></button>';

    return (
      '<div class="column" id="column-' + esc(column.id) + '" data-status="' + esc(column.id) + '">' +
        '<div class="column__head">' +
          '<h2 class="column__title">' + name +
            ' <span class="column__count">(0)</span>' +
          '</h2>' +
          '<div class="column__tools">' + tools.join("") + '</div>' +
        '</div>' +
      '</div>'
    );
  }

  /* Only run when the set of columns changes: it throws away the board, so
     anything half-typed inside it goes with it. */
  function renderColumns() {
    board.innerHTML = MP.columns.map(createColumnHTML).join("");
  }

  let rendering = false;

  // a redraw that arrived while something was being typed or dragged
  let redrawWaiting = false;

  /* Saving and drawing are separate because a change that came from another
     window is already saved. */
  function renderTasks() {
    MP.saveTasks();
    drawTasks();
  }

  function drawTasks() {
    rendering = true;
    redrawWaiting = false;
    const focused = focusKey(document.activeElement);

    // not a card whose title is still being typed: it has no id yet
    document.querySelectorAll(".task[data-id]").forEach(function (card) {
      card.remove();
    });

    const counts = {};
    MP.columns.forEach(function (column) {
      counts[column.id] = 0;
    });

    tasks.forEach(function (task) {
      if (!matchesSearch(task)) return;

      const column = columnFor(task.status);
      if (!column) return;

      counts[task.status] = (counts[task.status] || 0) + 1;
      column.insertAdjacentHTML("beforeend", createTaskCardHTML(task));
      updateCard(column.lastElementChild, task);
    });

    drawEmptyHint();
    drawNothingFound(Object.values(counts).every(function (count) { return count === 0; }));
    focusByKey(focused);

    MP.columns.forEach(function (column) {
      const el = columnFor(column.id);
      const label = el ? el.querySelector(".column__count") : null;
      if (label) label.textContent = "(" + counts[column.id] + ")";
    });

    MP.dataChanged();
    rendering = false;
  }

  /* Redraw when something outside the board changes a task — the timer bumps
     cyclesUsed when a pomodoro lands. The flag stops the loop, since
     renderTasks itself announces the change for the sidebar. */
  MP.onDataChanged(function () {
    if (rendering) return;

    if (isBusy()) {
      redrawWaiting = true;
      return;
    }

    if (columnsChanged()) renderColumns();
    drawTasks();
  });

  function isBusy() {
    if (draggedElement !== null) return true;
    const active = document.activeElement;
    // a list that is open: the redraw would close it
    return board.contains(active) && active.closest("input, textarea, select") !== null;
  }

  /* Another window added or deleted a column. */
  function columnsChanged() {
    const drawn = Array.from(board.querySelectorAll(".column[data-status]")).map(function (column) {
      return column.dataset.status;
    });
    return drawn.join("|") !== MP.columns.map(function (column) { return column.id; }).join("|");
  }

  board.addEventListener("focusout", function () {
    setTimeout(function () {
      if (redrawWaiting && !isBusy()) {
        if (columnsChanged()) renderColumns();
        drawTasks();
      }
    }, 0);
  });

  /* One line on a board with no tasks at all. A search that finds nothing is
     not an empty board. */
  function drawEmptyHint() {
    const old = document.getElementById("board-empty");
    if (old) old.remove();
    if (tasks.length > 0) return;

    const column = columnFor(MP.firstOpenColumn());
    if (!column) return;

    const hint = document.createElement("p");
    hint.id = "board-empty";
    hint.className = "empty";
    hint.textContent = "press + and write your first task.";
    column.appendChild(hint);
  }

  const boardMessage = document.getElementById("board-message");

  function clearSearch() {
    searchTerm = "";
    if (searchInput) searchInput.value = "";
  }

  function drawNothingFound(nothing) {
    const show = nothing && searchTerm !== "";
    // left alone while it stays the same, or it would be announced per letter
    if (show === (boardMessage.childElementCount > 0)) return;
    boardMessage.replaceChildren();
    if (!show) return;

    const text = document.createElement("p");
    text.textContent = "no task matches that search.";
    const clear = document.createElement("button");
    clear.type = "button";
    clear.className = "btn";
    clear.textContent = "clear search";
    clear.addEventListener("click", function () {
      clearSearch();
      drawTasks();
      searchInput.focus();
    });
    boardMessage.append(text, clear);
  }

  /* --------------------------------------------------------------------------
     A name typed straight into the board: a new task, a new column, a column's
     new name. Enter keeps the text and so does clicking away; Escape drops it.
     `onDone` gets the text, or an empty string when there is nothing to keep,
     and whether a key closed the field.
     -------------------------------------------------------------------------- */

  /* Leaving a field with the mouse blurs it before the click arrives. A redraw
     in between would take away the button being clicked, so it waits for the
     button of the mouse to come up. What was typed is saved before that. */
  let pressed = false;
  window.addEventListener("pointerdown", function () { pressed = true; }, true);
  ["pointerup", "pointercancel"].forEach(function (name) {
    window.addEventListener(name, function () { pressed = false; }, true);
  });

  function afterPress(redraw) {
    if (!pressed) {
      redraw();
      return;
    }
    window.addEventListener("pointerup", function () { setTimeout(redraw, 0); }, { once: true });
  }

  function nameField(input, onDone) {
    /* Taking the field off the page blurs it, which would finish it a second
       time from inside the first. */
    let finished = false;

    function done(text, byKey) {
      if (finished) return;
      finished = true;
      onDone(text.trim(), byKey);
    }

    input.addEventListener("blur", function () {
      // another program came to the front: the field is still being used
      if (document.activeElement === input) return;
      done(input.value, false);
    });

    input.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== "Escape") return;
      event.preventDefault();
      done(event.key === "Enter" ? input.value : "", true);
    });

    input.focus();
  }

  /* --------------------------------------------------------------------------
     Adding tasks
     -------------------------------------------------------------------------- */

  function startNewTask(column, status) {
    const existing = document.getElementById("new-task-input");
    if (existing) existing.blur();   // which keeps its text and closes it

    const inputHTML = `
      <div class="task">
        <div class="task__head">
          <input type="text" id="new-task-input" class="task__head-input" placeholder="task title..." aria-label="task title">
        </div>
      </div>
    `;

    const head = column.querySelector(".column__head");
    head.insertAdjacentHTML("afterend", inputHTML);

    const input = document.getElementById("new-task-input");

    nameField(input, function (title, byKey) {
      if (title !== "") {
        /* On top, where it was typed. At the end of a long column it would land
           out of sight. */
        tasks.unshift(MP.normalizeTask({
          id: MP.nextTaskId,
          title: title,
          status: status,
          createdAt: Date.now()
        }));
        MP.nextTaskId = MP.nextTaskId + 1;
        clearSearch();   // the new card may not match it, and would vanish at once
        MP.saveTasks();
      }

      afterPress(function () {
        const card = input.closest(".task");
        if (card) card.remove();
        if (title !== "") drawTasks();
      });

      // back on the +, so the next task is one more Enter away
      const add = byKey && column.querySelector('[data-action="add-task"]');
      if (add) add.focus();
    });
  }

  /* The column heads are redrawn whenever the columns change, so their
     buttons are caught on the way up instead of being bound one by one. */
  board.addEventListener("click", function (event) {
    const addButton = event.target.closest('[data-action="add-task"]');
    if (addButton) {
      const column = addButton.closest(".column");
      startNewTask(column, column.dataset.status);
      return;
    }

    const renameButton = event.target.closest('[data-action="rename-column"]');
    if (renameButton) {
      startRename(renameButton.closest(".column"));
      return;
    }

    const deleteButton = event.target.closest('[data-action="delete-column"]');
    if (deleteButton) {
      openDeleteColumnDialog(deleteButton.closest(".column").dataset.status);
    }
  });

  /* --------------------------------------------------------------------------
     Adding and deleting columns

     A new column is typed in place, the same way a new task is: a draft
     column with an input where its name goes. It lands after the last open
     column, so completed and cancelled stay on the right where finish and
     cancel put things.
     -------------------------------------------------------------------------- */

  function openColumnCount() {
    return MP.columns.filter(function (column) {
      return column.kind === "open";
    }).length;
  }

  function startNewColumn() {
    const existing = document.getElementById("new-column-input");
    if (existing) {
      existing.focus();
      return;
    }

    const draft = document.createElement("div");
    draft.className = "column column--draft";
    draft.innerHTML =
      '<div class="column__head">' +
        '<input type="text" id="new-column-input" class="column__name-input" ' +
        'placeholder="column name..." aria-label="name the new column">' +
      '</div>';

    /* Before the first column that is not an open one, i.e. before completed. */
    const columnElements = Array.from(board.querySelectorAll(".column"));
    const firstClosed = columnElements[openColumnCount()] || null;
    if (firstClosed) board.insertBefore(draft, firstClosed);
    else board.appendChild(draft);

    nameField(draft.querySelector("input"), function (name, byKey) {
      if (name !== "") {
        MP.columns.splice(openColumnCount(), 0, {
          id: "col-" + Date.now().toString(36),
          name: name,
          kind: "open",
          fixed: false
        });
        MP.saveColumns();
      }
      afterPress(function () {
        draft.remove();
        if (name === "") return;
        renderColumns();
        drawTasks();
      });
      if (byKey) addColumnBtn.focus();
    });
    draft.scrollIntoView({ block: "nearest", inline: "end", behavior: "smooth" });
  }

  /* Only the ones you added: the app itself names the other four. */
  function startRename(columnElement) {
    const id = columnElement.dataset.status;
    const title = columnElement.querySelector(".column__title");
    const column = MP.columnById(id);

    const input = document.createElement("input");
    input.type = "text";
    input.className = "column__name-input";
    input.setAttribute("aria-label", "column name");
    input.value = column.name;
    title.replaceWith(input);

    nameField(input, function (name, byKey) {
      const current = MP.columnById(id);
      if (name !== "" && current) {
        current.name = name;
        MP.saveColumns();
      }
      afterPress(function () {
        renderColumns();
        drawTasks();
      });
      const redrawn = byKey && columnFor(id);
      if (redrawn) redrawn.querySelector(".column__rename").focus();
    });
  }

  const addColumnBtn = document.getElementById("add-column-btn");
  if (addColumnBtn) addColumnBtn.addEventListener("click", startNewColumn);

  function openDeleteColumnDialog(id) {
    const column = MP.columnById(id);
    if (!column || column.fixed) return;

    const stranded = tasks.filter(function (task) {
      return task.status === id;
    }).length;

    const fallback = MP.columnById(MP.firstOpenColumn());

    pendingColumnId = id;
    deleteColumnName.textContent = column.name;
    deleteColumnHint.textContent = stranded === 0
      ? "the column is empty, so nothing moves."
      : stranded + (stranded === 1 ? " task moves" : " tasks move") +
        " back to " + (fallback ? fallback.name : "to do") + ". no work is deleted.";

    deleteColumnDialog.showModal();
  }

  function closeDeleteColumnDialog() {
    pendingColumnId = null;
    deleteColumnDialog.close();
  }

  document.getElementById("delete-column-keep").addEventListener("click", closeDeleteColumnDialog);

  /* A dialog that closes takes the focused button with it. After a mouse or a
     finger nothing should move, so this only acts for the keyboard. */
  function byKeyboard(event) {
    return event.currentTarget.matches(":focus-visible");
  }

  document.getElementById("delete-column-confirm").addEventListener("click", function (event) {
    const id = pendingColumnId;
    if (id === null) return;
    const refocus = byKeyboard(event);

    MP.columns = MP.columns.filter(function (column) {
      return column.id !== id;
    });
    MP.saveColumns();

    /* The tasks outlive the column they were in. */
    const fallback = MP.firstOpenColumn();
    tasks.forEach(function (task) {
      if (task.status === id) task.status = fallback;
    });

    closeDeleteColumnDialog();
    renderColumns();
    renderTasks();
    if (refocus) addColumnBtn.focus();
  });

  /* --------------------------------------------------------------------------
     Search
     -------------------------------------------------------------------------- */

  if (searchInput) {
    searchInput.addEventListener("input", function () {
      searchTerm = searchInput.value.trim().toLowerCase();
      renderTasks();
    });
  }

  /* "/" focuses the search box, like the placeholder promises. */
  document.addEventListener("keydown", function (event) {
    if (event.key !== "/") return;
    const tag = document.activeElement ? document.activeElement.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (!searchInput) return;
    event.preventDefault();
    searchInput.focus();
  });

  /* "n" opens a new task in the first column. Not during the tour, which has
     its own use for the board. */
  document.addEventListener("keydown", function (event) {
    if (!MP.isShortcut(event, "n") || document.body.classList.contains("tour-running")) return;
    const column = columnFor(MP.firstOpenColumn());
    if (!column) return;
    event.preventDefault();
    startNewTask(column, column.dataset.status);
  });

  /* --------------------------------------------------------------------------
     Cancel / delete dialogs
     -------------------------------------------------------------------------- */

  /* `beforeId` is where a dragged card was dropped, so it can land there once
     the reason has been asked. Undefined for the buttons. */
  function openCancelDialog(task, beforeId) {
    pendingCancelId = task.id;
    pendingCancelBefore = beforeId;
    cancelDialogTask.textContent = task.title;
    cancelReasonInput.value = task.cancelReason || "";
    cancelDialog.showModal();
    cancelReasonInput.focus();
  }

  function openDeleteDialog(task) {
    pendingDeleteId = task.id;
    deleteDialogTask.textContent = task.title;
    deleteDialog.showModal();
  }

  if (cancelDialog) {
    document.getElementById("cancel-dialog-keep").addEventListener("click", function () {
      pendingCancelId = null;
      cancelDialog.close();
    });

    document.getElementById("cancel-dialog-confirm").addEventListener("click", function (event) {
      const refocus = byKeyboard(event);
      const task = findTask(pendingCancelId);
      if (task) {
        setStatus(task, "cancelled", cancelReasonInput.value.trim());
        if (pendingCancelBefore !== undefined) placeBefore(task, pendingCancelBefore);
      }
      pendingCancelId = null;
      cancelDialog.close();
      renderTasks();
      if (refocus && task) focusByKey({ taskId: String(task.id), action: "edit-title" });
    });
  }

  if (deleteDialog) {
    document.getElementById("delete-dialog-keep").addEventListener("click", function () {
      pendingDeleteId = null;
      deleteDialog.close();
    });

    /* The card is gone, so the keyboard goes to the next one in the column. */
    document.getElementById("delete-dialog-confirm").addEventListener("click", function (event) {
      const refocus = byKeyboard(event);
      const task = findTask(pendingDeleteId);
      const card = task && board.querySelector('.task[data-id="' + task.id + '"]');
      const next = card && (card.nextElementSibling || card.previousElementSibling);
      if (task) {
        if (MP.timer) MP.timer.taskRemoved(task.id);
        tasks.splice(tasks.indexOf(task), 1);
      }
      pendingDeleteId = null;
      deleteDialog.close();
      renderTasks();
      if (!refocus) return;
      if (next && next.dataset.id) focusByKey({ taskId: next.dataset.id, action: "edit-title" });
      else searchInput.focus();
    });
  }

  /* --------------------------------------------------------------------------
     Editing in place

     The text is swapped for a field, and leaving it swaps it back. Enter and
     clicking away save, Escape puts the old text back. After a key the focus
     returns to the text; after a click it goes where the user was going.
     -------------------------------------------------------------------------- */

  const FIELD_LABELS = {
    "edit-title": "task title",
    "edit-due": "due date",
    "edit-notes": "description",
    "edit-subtask": "subtask title"
  };

  function editInPlace(text, field, saveKeys, save) {
    const back = focusKey(text);
    back.byKeyboard = true;   // only used when a key closed the field
    field.setAttribute("aria-label", FIELD_LABELS[text.dataset.action]);
    text.replaceWith(field);
    field.focus();

    /* Redrawing takes the field off the page, which blurs it, which would
       save a second time. */
    let saved = false;

    function finish(nextFocus, dropped) {
      if (saved) return;
      saved = true;
      if (!dropped) save();
      MP.saveTasks();
      afterPress(function () {
        drawTasks();
        focusByKey(nextFocus);
      });
    }

    field.addEventListener("blur", function (event) {
      if (!saved) justSavedEdit = true;
      finish(focusKey(event.relatedTarget));
    });

    field.addEventListener("keydown", function (event) {
      const dropped = event.key === "Escape";
      if (!dropped && saveKeys.indexOf(event.key) === -1) return;
      event.preventDefault();
      finish(back, dropped);
    });
  }

  /* The notes are a paragraph that acts as a button, and only a real button
     turns Enter and Space into a click by itself. */
  board.addEventListener("keydown", function (event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (!event.target.matches(".task__notes")) return;
    event.preventDefault();
    event.target.click();
  });

  /* --------------------------------------------------------------------------
     One click listener for the whole board (event delegation)
     -------------------------------------------------------------------------- */

  document.addEventListener("click", function (event) {
    const action = event.target.dataset ? event.target.dataset.action : undefined;
    const taskId = event.target.dataset && event.target.dataset.taskId !== undefined
      ? Number(event.target.dataset.taskId)
      : null;

    if (action === "delete-subtask") {
      const task = findTask(taskId);
      const index = Number(event.target.dataset.subtaskIndex);
      const removed = task.subtasks.splice(index, 1)[0];
      renderTasks();
      MP.notice({
        text: "subtask deleted.",
        undo: function () {
          const current = findTask(taskId);
          if (!current) return;
          current.subtasks.splice(index, 0, removed);
          renderTasks();
        }
      });
      return;
    }

    if (action === "move") {
      moveTo(findTask(taskId), event.target.dataset.status);
      return;
    }

    if (action === "toggle-subtask") {
      const task = findTask(taskId);
      const index = Number(event.target.dataset.subtaskIndex);
      task.subtasks[index].done = !task.subtasks[index].done;
      renderTasks();
      return;
    }

    if (event.target.closest(".checklist__item--ghost")) {
      const ghostItem = event.target.closest(".checklist__item--ghost");
      const id = Number(ghostItem.dataset.taskId);

      const inputHTML = `<input type="text" class="search__input" placeholder="subtask title..." aria-label="subtask title">`;
      ghostItem.insertAdjacentHTML("beforebegin", inputHTML);

      const input = ghostItem.previousElementSibling;

      nameField(input, function (text, byKey) {
        const task = findTask(id);
        if (text !== "" && task) {
          task.subtasks.push({ text: text, done: false });
          MP.saveTasks();
        }
        afterPress(function () {
          input.remove();
          drawTasks();
        });
        if (byKey) focusByKey({ taskId: String(id), action: "add-subtask" });
      });
      return;
    }

    if (action === "edit-subtask") {
      const span = event.target;
      const task = findTask(taskId);
      const index = Number(span.dataset.subtaskIndex);

      const input = document.createElement("input");
      input.type = "text";
      input.className = "search__input";
      input.value = task.subtasks[index].text;

      editInPlace(span, input, ["Enter"], function () {
        const text = input.value.trim();
        if (text !== "" && task.subtasks[index]) task.subtasks[index].text = text;
      });
      return;
    }

    if (action === "finish") {
      const task = findTask(taskId);
      finishTask(task);
      renderTasks();
      return;
    }

    if (action === "reopen") {
      const task = findTask(taskId);
      // the reason stays with the task, ready if it is cancelled again
      setStatus(task, "todo");
      renderTasks();
      return;
    }

    if (action === "cancel") {
      openCancelDialog(findTask(taskId));
      return;
    }

    if (action === "delete") {
      openDeleteDialog(findTask(taskId));
      return;
    }

    if (action === "collapse") {
      const card = event.target.closest(".task");
      const toggle = document.getElementById("task-" + card.dataset.id + "-toggle");
      toggle.checked = false;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
      // this button just disappeared, so the keyboard goes to the title
      card.querySelector(".task__head-label").focus();
      return;
    }

    if (action === "focus") {
      const task = findTask(taskId);

      /* Starting a pomodoro on a task means it is being worked on now, from
         whichever waiting column it sat in. A task already finished or
         cancelled stays where it is. */
      const was = task.status;
      const from = MP.columnById(was);
      const moves = from && from.kind === "open" && was !== "in-progress";
      if (moves) setStatus(task, "in-progress");

      if (MP.timer) {
        MP.timer.focusTask(taskId, function () {
          const current = findTask(taskId);
          if (moves && current && current.status === "in-progress") setStatus(current, was);
          renderTasks();
        });
      }
      renderTasks();
      return;
    }

    if (action === "edit-title") {
      const span = event.target;
      const task = findTask(taskId);
      const card = span.closest(".task");
      const toggle = document.getElementById("task-" + card.dataset.id + "-toggle");

      // First click on a collapsed card opens it; editing needs a second click.
      if (!toggle.checked) {
        toggle.checked = true;
        toggle.dispatchEvent(new Event("change", { bubbles: true }));
        return;
      }

      const input = document.createElement("input");
      input.type = "text";
      input.className = "task__head-input";
      input.value = task.title;

      editInPlace(span, input, ["Enter"], function () {
        const newTitle = input.value.trim();
        if (newTitle !== "") task.title = newTitle;
        if (MP.timer) MP.timer.render();
      });
      return;
    }

    if (action === "edit-notes") {
      const paragraph = event.target;
      const task = findTask(taskId);

      const textarea = document.createElement("textarea");
      textarea.className = "task__notes-input";
      textarea.value = task.notes;

      editInPlace(paragraph, textarea, [], function () {
        task.notes = textarea.value.trim();
      });
      return;
    }

    if (action === "edit-due") {
      const paragraph = event.target;
      const task = findTask(taskId);

      const input = document.createElement("input");
      input.type = "datetime-local";
      input.className = "task__due-input";
      input.value = dueDateInputValue(task);

      editInPlace(paragraph, input, ["Enter"], function () {
        task.dueDate = input.value === "" ? "" : new Date(input.value).toISOString();
      });
      return;
    }

    /* Clicking the empty part of a card's head expands or collapses it. The
       grip is not empty part: a drag that ends there also fires a click, and
       a card that pops open every time it is moved reads as a bug. */
    if (event.target.closest(".task__head") &&
        !event.target.closest(".task__head-label") &&
        !event.target.closest("[data-grip]") &&
        !event.target.closest(".task__actions")) {
      if (justSavedEdit) {
        justSavedEdit = false;
        return;
      }

      const card = event.target.closest(".task");
      if (!card.dataset.id) return;
      const toggle = document.getElementById("task-" + card.dataset.id + "-toggle");
      toggle.checked = !toggle.checked;
      toggle.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });

  board.addEventListener("change", function (event) {
    if (!event.target.matches(".task__column-select")) return;
    const task = findTask(Number(event.target.dataset.taskId));
    const status = event.target.value;
    // shows the old column until the move is made: a cancel still has to be confirmed
    event.target.value = task.status;
    // that window gives the keyboard back to whatever had it, and an option of a
    // list that closed cannot take it
    event.target.focus();
    moveTo(task, status);
  });

  /* In a browser that draws its own list, an arrow key on the closed one picks
     the next column at once, which would move the card one column per press. So
     the arrows open the list, as they do in Chrome and Edge. */
  board.addEventListener("keydown", function (event) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!event.target.matches(".task__column-select") || !event.target.showPicker) return;
    if (CSS.supports("appearance", "base-select")) return;
    event.preventDefault();
    event.target.showPicker();
  });

  document.addEventListener("change", function (event) {
    if (!event.target.classList.contains("task__toggle")) return;
    const task = findTask(Number(event.target.dataset.taskId));
    if (!task) return;
    task.expanded = event.target.checked;
    const title = board.querySelector('.task[data-id="' + task.id + '"] .task__head-label');
    if (title) title.setAttribute("aria-expanded", task.expanded);
    MP.saveTasks();
  });

  /* --------------------------------------------------------------------------
     Drag and drop — pointer-tracked, not the native HTML5 API

     Pointer events cover a mouse, a finger and a pen in one code path, which
     is why this is not `mousedown` any more. The two devices still need
     different openings, though:

       - a mouse can start a drag anywhere on the card, because moving a mouse
         means moving a mouse. Five pixels of travel separate a drag from a
         click.
       - a finger cannot. A drag that started anywhere on the card would make
         the column unscrollable, so touch drags start only on the grip, whose
         `touch-action: none` (mobile.css) is what hands the gesture over.
     -------------------------------------------------------------------------- */

  const placeholder = document.createElement("div");
  placeholder.className = "drop-placeholder";

  let draggedElement = null;
  let draggedTaskId = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let offsetX = 0;
  let offsetY = 0;
  let isDraggingCard = false;

  let dragFromGrip = false;

  /* Moves a task in front of another one, or to the end when there is none. */
  function placeBefore(task, beforeId) {
    tasks.splice(tasks.indexOf(task), 1);
    const index = beforeId === null ? -1 : tasks.findIndex(function (t) { return t.id === beforeId; });
    if (index === -1) tasks.push(task);
    else tasks.splice(index, 0, task);
  }

  document.addEventListener("pointerdown", function (event) {
    if (!event.isPrimary) return;

    const grip = event.target.closest("[data-grip]");

    /* Controls inside a card must keep working, so they never start a drag.
       The title is a button too, but it is most of the card's head, and the
       head is what a mouse drags. */
    const title = event.target.closest(".task__head-label");
    if (!grip && !title && event.target.closest("button, input, textarea, .task__column, .checklist__item, .task__notes, .task__due")) return;

    // a finger on anything but the grip is a scroll, not a drag
    if (event.pointerType !== "mouse" && !grip) return;

    const card = event.target.closest(".task");
    if (!card || !card.dataset.id) return;

    document.body.style.userSelect = "none";
    draggedElement = card;
    draggedTaskId = Number(card.dataset.id);
    dragFromGrip = grip !== null;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
  });

  let pointer = null;
  let scrollFrame = null;

  function columnUnderPointer() {
    const below = document.elementFromPoint(pointer.x, pointer.y);
    return below ? below.closest(".column[data-status]") : null;
  }

  document.addEventListener("pointermove", function (event) {
    if (draggedElement === null) return;

    if (!isDraggingCard) {
      /* The grip exists to be dragged, so it needs no threshold: waiting
         five pixels only makes the card feel late to a finger. */
      if (!dragFromGrip) {
        const deltaX = Math.abs(event.clientX - dragStartX);
        const deltaY = Math.abs(event.clientY - dragStartY);
        if (deltaX <= 5 && deltaY <= 5) return;
      }

      isDraggingCard = true;

      const rect = draggedElement.getBoundingClientRect();
      offsetX = dragStartX - rect.left;
      offsetY = dragStartY - rect.top;

      draggedElement.style.position = "fixed";
      draggedElement.style.zIndex = "1000";
      draggedElement.style.width = rect.width + "px";
      draggedElement.style.left = rect.left + "px";
      draggedElement.style.top = rect.top + "px";
      draggedElement.style.pointerEvents = "none";
    }

    draggedElement.style.left = (event.clientX - offsetX) + "px";
    draggedElement.style.top = (event.clientY - offsetY) + "px";

    pointer = { x: event.clientX, y: event.clientY };
    findSlot();
    if (scrollFrame === null) scrollFrame = requestAnimationFrame(scrollNearEdges);
  });

  /* The slot under the pointer. Off the board there is none, and letting go
     there leaves the card where it was. */
  function findSlot() {
    const column = columnUnderPointer();
    if (!column) {
      placeholder.remove();
      return;
    }

    const cardsInColumn = Array.from(column.querySelectorAll(".task")).filter(function (card) {
      return card !== draggedElement;
    });

    let nextCard = null;
    for (let i = 0; i < cardsInColumn.length; i = i + 1) {
      const rect = cardsInColumn[i].getBoundingClientRect();
      if (pointer.y < rect.top + rect.height / 2) {
        nextCard = cardsInColumn[i];
        break;
      }
    }

    if (nextCard) column.insertBefore(placeholder, nextCard);
    else column.appendChild(placeholder);
  }

  /* How close to an edge a dragged card starts scrolling, and how far one
     frame scrolls at the very edge. */
  const SCROLL_EDGE = 48;
  const SCROLL_STEP = 14;

  function edgeSpeed(position, start, end) {
    if (position < start + SCROLL_EDGE) return -SCROLL_STEP * Math.min(1, (start + SCROLL_EDGE - position) / SCROLL_EDGE);
    if (position > end - SCROLL_EDGE) return SCROLL_STEP * Math.min(1, (position - end + SCROLL_EDGE) / SCROLL_EDGE);
    return 0;
  }

  /* A column can be off the side of the window, and a slot below the end of a
     long column. Runs every frame, because a hand that has reached the edge
     stops moving. */
  function scrollNearEdges() {
    scrollFrame = null;
    if (!isDraggingCard) return;

    const box = board.getBoundingClientRect();

    // the box and not the column under the pointer: the gap between two
    // columns passes under it too, and would stop the scroll there
    if (pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom) {
      const column = columnUnderPointer();
      const wasLeft = board.scrollLeft;
      const wasTop = column ? column.scrollTop : 0;

      // on a phone the board snaps from column to column and is not dragged
      if (getComputedStyle(board).scrollSnapType === "none") {
        board.scrollLeft += edgeSpeed(pointer.x, box.left, box.right);
      }
      if (column) column.scrollTop += edgeSpeed(pointer.y, box.top, box.bottom);
      if (board.scrollLeft !== wasLeft || (column && column.scrollTop !== wasTop)) findSlot();
    }

    scrollFrame = requestAnimationFrame(scrollNearEdges);
  }

  function endDrag() {
    const moved = isDraggingCard;
    placeholder.remove();
    draggedElement = null;
    draggedTaskId = null;
    dragFromGrip = false;
    isDraggingCard = false;
    document.body.style.userSelect = "";
    if (moved) renderTasks();   // which also puts the lifted card back in its column
  }

  document.addEventListener("pointercancel", function () {
    if (draggedElement !== null) endDrag();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "Escape" || !isDraggingCard) return;
    event.preventDefault();
    endDrag();

    /* The button is still down, and letting it go over the card would count as
       a click on it. */
    function swallow(click) {
      click.stopPropagation();
      click.preventDefault();
    }
    window.addEventListener("click", swallow, true);
    window.addEventListener("pointerup", function () {
      setTimeout(function () { window.removeEventListener("click", swallow, true); }, 0);
    }, { once: true });
  });

  document.addEventListener("pointerup", function (event) {
    if (draggedElement === null) return;

    if (isDraggingCard) {
      pointer = { x: event.clientX, y: event.clientY };
      const column = columnUnderPointer();

      if (column) {
        const task = findTask(draggedTaskId);
        const status = column.dataset.status;

        const nextCard = placeholder.nextElementSibling;
        const nextId = nextCard && nextCard.dataset.id ? Number(nextCard.dataset.id) : null;

        if (task && status === "cancelled" && task.status !== "cancelled") {
          // same question as the cancel button; keeping the task leaves it here
          openCancelDialog(task, nextId);
        } else if (task) {
          if (status === "completed" && task.status !== "completed") finishTask(task);
          else if (task.status !== status) setStatus(task, status);
          placeBefore(task, nextId);
        }
      }
    }

    endDrag();
  });

  /* --------------------------------------------------------------------------
     Go
     -------------------------------------------------------------------------- */

  renderColumns();
  renderTasks();
  if (MP.timer) MP.timer.watch(updateCards);
  setInterval(updateCards, 5000);   // a due date turns late while the app is open
})();
