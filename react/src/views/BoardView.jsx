import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { isShortcut, useMadpomo } from "../store.jsx";
import TaskCard from "../components/TaskCard.jsx";
import { taskState } from "../lib/stats.js";
import * as db from "../lib/storage.js";

/* The list with one task moved in front of another, or to the end. */
function placeBefore(list, taskId, beforeId) {
  const task = list.find((t) => t.id === taskId);
  if (!task) return list;
  const rest = list.filter((t) => t.id !== taskId);
  const index = beforeId === null ? -1 : rest.findIndex((t) => t.id === beforeId);
  if (index === -1) rest.push(task);
  else rest.splice(index, 0, task);
  return rest;
}

/* How close to an edge a dragged card starts scrolling, and how far one frame
   scrolls at the very edge. */
const SCROLL_EDGE = 48;
const SCROLL_STEP = 14;

function edgeSpeed(position, start, end) {
  if (position < start + SCROLL_EDGE) return -SCROLL_STEP * Math.min(1, (start + SCROLL_EDGE - position) / SCROLL_EDGE);
  if (position > end - SCROLL_EDGE) return SCROLL_STEP * Math.min(1, (position - end + SCROLL_EDGE) / SCROLL_EDGE);
  return 0;
}

/* A field for a name typed straight into the board: a new task, a new column,
   a column's new name. Enter keeps the text and so does clicking away; Escape
   drops it. `onDone` gets the text, or an empty string when there is nothing
   to keep, and whether a key closed the field. */
function NameField({ initial = "", onDone, ...rest }) {
  const [value, setValue] = useState(initial);

  // moving the focus after a key blurs the field, which would finish it twice
  const doneRef = useRef(false);

  function done(text, byKey) {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone(text.trim(), byKey);
  }

  return (
    <input
      type="text"
      value={value}
      autoFocus
      onChange={(event) => setValue(event.target.value)}
      onBlur={(event) => {
        // another program came to the front: the field is still being used
        if (document.activeElement === event.target) return;
        done(value, false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        done(event.key === "Enter" ? value : "", true);
      }}
      {...rest}
    />
  );
}

/* A dialog that closes takes the focused button with it. After a mouse or a
   finger nothing should move, so this only acts for the keyboard. */
function focusAfterDialog(event, find) {
  if (!event.currentTarget.matches(":focus-visible")) return;
  requestAnimationFrame(() => {
    const element = find();
    if (element) element.focus();
  });
}

const cardTitle = (id) => document.querySelector('.task[data-id="' + id + '"] .task__head-label');

const thisMinute = () => Math.floor(Date.now() / 60000);

export default function BoardView() {
  const {
    tasks, setTasks, timer, addTask, removeTask, setTaskStatus, columns, addColumn, renameColumn, removeColumn
  } = useMadpomo();

  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(null); // the status a new card is being typed into
  const [cancelFor, setCancelFor] = useState(null);
  const cancelDropRef = useRef(null); // where a card dragged to cancelled was dropped
  const [deleteFor, setDeleteFor] = useState(null);
  const [reason, setReason] = useState("");
  const [namingColumn, setNamingColumn] = useState(false);
  const [renaming, setRenaming] = useState(null); // the id of a column being renamed
  const [deleteColumnFor, setDeleteColumnFor] = useState(null);

  /* ---- due dates ------------------------------------------------------
     A date turns late while the app is open. Checked every few seconds and
     kept to the minute, because React skips the redraw while the value is the
     same, and a computer that slept is right at once.
     --------------------------------------------------------------------- */

  const [, setMinute] = useState(thisMinute);

  useEffect(() => {
    const id = setInterval(() => setMinute(thisMinute()), 5000);
    return () => clearInterval(id);
  }, []);

  /* ---- search --------------------------------------------------------- */

  const searchRef = useRef(null);
  const term = search.trim().toLowerCase();

  useEffect(() => {
    function onKey(event) {
      if (event.key !== "/") return;
      const tag = document.activeElement ? document.activeElement.tagName : "";
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      event.preventDefault();
      if (searchRef.current) searchRef.current.focus();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* "n" opens a new task in the first column. Not during the tour, which has
     its own use for the board. */
  useEffect(() => {
    function onKey(event) {
      if (!isShortcut(event, "n") || document.body.classList.contains("tour-running")) return;
      event.preventDefault();
      setAdding(db.firstOpenColumn(columns));
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [columns]);

  /* Back on the +, so the next task is one more Enter away. */
  function backToAdd(columnId) {
    const add = document.getElementById("add-" + columnId + "-btn");
    if (add) add.focus();
  }

  function closeNewTask(title, byKey) {
    if (title !== "") {
      addTask(title, adding);
      setSearch("");   // the new card may not match it, and would vanish at once
    }
    setAdding(null);
    if (byKey) backToAdd(adding);
  }

  function closeNewColumn(name, byKey) {
    addColumn(name);
    setNamingColumn(false);
    if (byKey) document.getElementById("add-column-btn").focus();
  }

  function closeRename(id, name, byKey) {
    renameColumn(id, name);
    setRenaming(null);
    if (!byKey) return;
    requestAnimationFrame(() => {
      const title = document.querySelector('.column[data-status="' + CSS.escape(id) + '"] .column__rename');
      if (title) title.focus();
    });
  }

  function matches(task) {
    if (term === "") return true;
    return [task.title, task.notes]
      .concat(task.subtasks.map((s) => s.text))
      .join(" ")
      .toLowerCase()
      .includes(term);
  }

  const visible = tasks.filter(matches);

  const openColumnCount = useMemo(
    () => columns.filter((column) => column.kind === "open").length,
    [columns]
  );

  /* ---- drag and drop --------------------------------------------------
     Pointer-tracked, like the plain-JS version: the card follows the pointer
     and a placeholder shows the slot it would land in.

     Pointer events cover a mouse, a finger and a pen in one code path, but
     the two devices need different openings. A mouse can start a drag
     anywhere on the card, five pixels of travel apart from a click. A finger
     cannot — a drag that started anywhere would make the column unscrollable
     — so touch drags start only on the grip, whose `touch-action: none`
     (mobile.css) is what hands the gesture over.
     --------------------------------------------------------------------- */

  const dragRef = useRef(null);
  const dropRef = useRef(null);
  const [dragBox, setDragBox] = useState(null);
  const [drop, setDrop] = useState(null);
  const [dragId, setDragId] = useState(null);

  function onCardPointerDown(event, task) {
    if (!event.isPrimary) return;

    const grip = event.target.closest("[data-grip]");
    /* The title is a button too, but it is most of the card's head, and the
       head is what a mouse drags. */
    const title = event.target.closest(".task__head-label");
    if (!grip && !title && event.target.closest("button, input, textarea, .task__column, .checklist__item, .task__notes, .task__due")) return;

    // a finger on anything but the grip is a scroll, not a drag
    if (event.pointerType !== "mouse" && !grip) return;

    const rect = event.currentTarget.getBoundingClientRect();
    dragRef.current = {
      id: task.id,
      startX: event.clientX,
      startY: event.clientY,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      /* The grip exists to be dragged, so it skips the threshold: waiting
         five pixels only makes the card feel late to a finger. */
      active: grip !== null
    };
    dropRef.current = null;
    setDragId(task.id);
    document.body.style.userSelect = "none";
  }

  useEffect(() => {
    if (dragId === null) return undefined;

    let pointer = null;
    let frame = null;

    function onMove(event) {
      const drag = dragRef.current;
      if (!drag) return;

      if (!drag.active) {
        const far = Math.abs(event.clientX - drag.startX) > 5 || Math.abs(event.clientY - drag.startY) > 5;
        if (!far) return;
        drag.active = true;
      }

      setDragBox({
        x: event.clientX - drag.offsetX,
        y: event.clientY - drag.offsetY,
        width: drag.width
      });

      pointer = { x: event.clientX, y: event.clientY };
      findDrop();
      if (frame === null) frame = requestAnimationFrame(scrollNearEdges);
    }

    function columnUnder({ x, y }) {
      const below = document.elementFromPoint(x, y);
      return below ? below.closest(".column[data-status]") : null;
    }

    /* The slot under the pointer. Off the board there is none, and letting go
       there leaves the card where it was. */
    function findDrop() {
      const drag = dragRef.current;
      const column = columnUnder(pointer);
      if (!column) {
        dropRef.current = null;
        setDrop(null);
        return;
      }

      const cards = Array.from(column.querySelectorAll(".task")).filter(
        (card) => Number(card.dataset.id) !== drag.id
      );

      let beforeId = null;
      for (const card of cards) {
        const rect = card.getBoundingClientRect();
        if (pointer.y < rect.top + rect.height / 2) {
          beforeId = Number(card.dataset.id);
          break;
        }
      }

      const next = { status: column.dataset.status, beforeId };
      dropRef.current = next;
      setDrop(next);
    }

    /* A column can be off the side of the window, and a slot below the end of a
       long column. Runs every frame, because a hand that has reached the edge
       stops moving. */
    function scrollNearEdges() {
      frame = null;
      if (!dragRef.current || !pointer) return;

      const board = boardRef.current;
      const box = board && board.getBoundingClientRect();

      // the box and not the column under the pointer: the gap between two
      // columns passes under it too, and would stop the scroll there
      if (box && pointer.x >= box.left && pointer.x <= box.right && pointer.y >= box.top && pointer.y <= box.bottom) {
        const column = columnUnder(pointer);
        const wasLeft = board.scrollLeft;
        const wasTop = column ? column.scrollTop : 0;

        // on a phone the board snaps from column to column and is not dragged
        if (getComputedStyle(board).scrollSnapType === "none") {
          board.scrollLeft += edgeSpeed(pointer.x, box.left, box.right);
        }
        if (column) column.scrollTop += edgeSpeed(pointer.y, box.top, box.bottom);
        if (board.scrollLeft !== wasLeft || (column && column.scrollTop !== wasTop)) findDrop();
      }

      frame = requestAnimationFrame(scrollNearEdges);
    }

    function onUp() {
      const drag = dragRef.current;
      const target = dropRef.current;

      if (drag && drag.active && target) {
        const moved = tasks.find((task) => task.id === drag.id);

        if (moved && target.status === "cancelled" && moved.status !== "cancelled") {
          // same question as the cancel button; keeping the task leaves it here
          openCancel(moved);
          cancelDropRef.current = target;
        } else {
          if (moved && moved.status !== target.status) setTaskStatus(drag.id, target.status);
          setTasks((list) => placeBefore(list, drag.id, target.beforeId));
        }
      }

      endDrag();
    }

    function endDrag() {
      dragRef.current = null;
      dropRef.current = null;
      setDragId(null);
      setDragBox(null);
      setDrop(null);
      document.body.style.userSelect = "";
    }

    function onKey(event) {
      if (event.key !== "Escape" || !dragRef.current || !dragRef.current.active) return;
      event.preventDefault();
      endDrag();

      /* The button is still down, and letting it go over the card would count
         as a click on it. */
      const swallow = (click) => {
        click.stopPropagation();
        click.preventDefault();
      };
      window.addEventListener("click", swallow, true);
      window.addEventListener(
        "pointerup",
        () => setTimeout(() => window.removeEventListener("click", swallow, true), 0),
        { once: true }
      );
    }

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", endDrag);
    window.addEventListener("keydown", onKey);
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", endDrag);
      window.removeEventListener("keydown", onKey);
    };
  }, [dragId, tasks, setTasks, setTaskStatus]);

  /* ---- the column pager, on a phone -----------------------------------
     mobile.css makes each column the full width of the screen, or half of it
     from 721px, and snaps the board between them. The chips say which columns
     exist, how full each one is, and which ones are on screen, and one tap
     beats five swipes to reach completed. Above 900px the whole row is
     display:none and none of this is visible.
     --------------------------------------------------------------------- */

  const boardRef = useRef(null);
  const [onScreen, setOnScreen] = useState(""); // the ids, joined

  /* Measured rather than worked out from an index: a column being named sits
     in the row too, so the chips and the DOM do not always line up. */
  function offsetWithin(board, column) {
    return column.getBoundingClientRect().left - board.getBoundingClientRect().left + board.scrollLeft;
  }

  useEffect(() => {
    const board = boardRef.current;
    if (!board) return undefined;

    /* A column is on screen when its middle is: one on a phone, two on a wider
       window, whatever the scroll is doing in between. */
    function read() {
      const ids = [];
      board.querySelectorAll(".column[data-status]").forEach((column) => {
        const middle = offsetWithin(board, column) - board.scrollLeft + column.offsetWidth / 2;
        if (middle >= 0 && middle < board.clientWidth) ids.push(column.dataset.status);
      });
      setOnScreen(ids.join("|"));
    }

    /* Scroll fires many times a frame on a flick; one read per frame is
       enough and leaves the main thread to the scroll itself. */
    let queued = false;
    function onScroll() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        read();
      });
    }

    read();
    board.addEventListener("scroll", onScroll, { passive: true });

    // a resize changes how many columns fit without scrolling anything
    const resized = new ResizeObserver(onScroll);
    resized.observe(board);
    return () => {
      resized.disconnect();
      board.removeEventListener("scroll", onScroll);
    };
  }, [columns]);

  function scrollToColumn(id) {
    const board = boardRef.current;
    const column = board && board.querySelector('.column[data-status="' + CSS.escape(id) + '"]');
    if (column) board.scrollTo({ left: offsetWithin(board, column), behavior: "smooth" });
  }

  /* ---- dialogs -------------------------------------------------------- */

  const cancelDialog = useRef(null);
  const deleteDialog = useRef(null);
  const deleteColumnDialog = useRef(null);

  useEffect(() => {
    const dialog = cancelDialog.current;
    if (!dialog) return;
    if (cancelFor && !dialog.open) dialog.showModal();
    if (!cancelFor && dialog.open) dialog.close();
  }, [cancelFor]);

  useEffect(() => {
    const dialog = deleteDialog.current;
    if (!dialog) return;
    if (deleteFor && !dialog.open) dialog.showModal();
    if (!deleteFor && dialog.open) dialog.close();
  }, [deleteFor]);

  useEffect(() => {
    const dialog = deleteColumnDialog.current;
    if (!dialog) return;
    if (deleteColumnFor && !dialog.open) dialog.showModal();
    if (!deleteColumnFor && dialog.open) dialog.close();
  }, [deleteColumnFor]);

  /* Says what the delete will actually do, counted at the moment it is asked. */
  const strandedText = useMemo(() => {
    if (!deleteColumnFor) return "";

    const stranded = tasks.filter((task) => task.status === deleteColumnFor.id).length;
    if (stranded === 0) return "the column is empty, so nothing moves.";

    const fallbackId = db.firstOpenColumn(columns.filter((column) => column.id !== deleteColumnFor.id));
    const fallback = columns.find((column) => column.id === fallbackId);

    return (
      stranded + (stranded === 1 ? " task moves" : " tasks move") +
      " back to " + (fallback ? fallback.name : "to do") + ". no work is deleted."
    );
  }, [deleteColumnFor, tasks, columns]);

  function openCancel(task) {
    cancelDropRef.current = null;
    setReason(task.cancelReason || "");
    setCancelFor(task);
  }

  function confirmCancel(event) {
    const { id } = cancelFor;
    const dropped = cancelDropRef.current;
    setTaskStatus(id, "cancelled", reason.trim());
    if (dropped) setTasks((list) => placeBefore(list, id, dropped.beforeId));
    setCancelFor(null);
    focusAfterDialog(event, () => cardTitle(id));
  }

  /* The card is gone, so the keyboard goes to the next one in the column. */
  function confirmDelete(event) {
    const cards = visible.filter((task) => task.status === deleteFor.status);
    const index = cards.findIndex((task) => task.id === deleteFor.id);
    const next = cards[index + 1] || cards[index - 1];

    removeTask(deleteFor.id);
    setDeleteFor(null);
    focusAfterDialog(event, () => (next ? cardTitle(next.id) : searchRef.current));
  }

  const nothingFound = term !== "" && visible.length === 0;

  return (
    <>
      <section className="toolbar">
        <h1 className="toolbar__title">MY BOARD</h1>
        <div className="toolbar__actions">
          <div className="search">
            <input
              ref={searchRef}
              type="search"
              className="search__input"
              placeholder="/ search tasks"
              aria-label="search tasks"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <button
            type="button"
            className="btn btn--primary"
            id="add-column-btn"
            onClick={() => setNamingColumn(true)}
          >
            +column
          </button>
        </div>
      </section>

      <nav className="pager" aria-label="columns">
        {columns.map((column) => (
          <button
            key={column.id}
            type="button"
            className="pager__chip"
            /* i18n.js reads this to translate the four built-in column
               names; a column you named yourself is left alone. */
            data-status={column.id}
            aria-current={onScreen.split("|").includes(column.id) ? "true" : undefined}
            onClick={() => scrollToColumn(column.id)}
          >
            {column.name}{" "}
            <span className="pager__count">
              ({visible.filter((task) => task.status === column.id).length})
            </span>
          </button>
        ))}
      </nav>

      {/* always there, because a screen reader only announces what is added to a
          region it already knows about */}
      <div className="board-message" role="status">
        {nothingFound ? (
          <>
            <p>no task matches that search.</p>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setSearch("");
                searchRef.current.focus();
              }}
            >
              clear search
            </button>
          </>
        ) : null}
      </div>

      <section className="board" aria-label="task board" ref={boardRef}>
        {columns.map((column, index) => {
          const cards = visible.filter((task) => task.status === column.id);
          const showPlaceholderAtEnd = drop && drop.status === column.id && drop.beforeId === null;

          /* The column being named sits where it will end up: after the last
             open column, so the board does not jump when it is committed. */
          const draftGoesBefore = namingColumn && index === openColumnCount;

          return (
            <Fragment key={column.id}>
              {draftGoesBefore ? (
                <div className="column column--draft">
                  <div className="column__head">
                    <NameField
                      className="column__name-input"
                      id="new-column-input"
                      placeholder="column name..."
                      aria-label="name the new column"
                      onDone={closeNewColumn}
                    />
                  </div>
                </div>
              ) : null}

            <div className="column" data-status={column.id}>
              <div className="column__head">
                {renaming === column.id ? (
                  <NameField
                    className="column__name-input"
                    aria-label="column name"
                    initial={column.name}
                    onDone={(name, byKey) => closeRename(column.id, name, byKey)}
                  />
                ) : (
                  <h2 className="column__title">
                    {column.fixed ? column.name : (
                      <button
                        type="button"
                        className="text-btn column__rename"
                        title={"rename column: " + column.name}
                        onClick={() => setRenaming(column.id)}
                      >
                        <span data-no-i18n>{column.name}</span>
                      </button>
                    )}
                    <span className="column__count">({cards.length})</span>
                  </h2>
                )}
                <div className="column__tools">
                  {column.kind === "open" ? (
                    <button
                      type="button"
                      className="btn btn--icon"
                      aria-label="add task"
                      id={"add-" + column.id + "-btn"}
                      onClick={() => setAdding(column.id)}
                    >
                      +
                    </button>
                  ) : null}
                  {!column.fixed ? (
                    <button
                      type="button"
                      className="btn btn--icon"
                      aria-label="delete column"
                      onClick={() => setDeleteColumnFor(column)}
                    >
                      x
                    </button>
                  ) : null}
                </div>
              </div>

              {adding === column.id ? (
                <div className="task">
                  <div className="task__head">
                    <NameField
                      className="task__head-input"
                      placeholder="task title..."
                      aria-label="task title"
                      onDone={closeNewTask}
                    />
                  </div>
                </div>
              ) : null}

              {cards.map((task) => (
                <div key={task.id} className="column__slot">
                  {drop && drop.status === column.id && drop.beforeId === task.id ? (
                    <div className="drop-placeholder" />
                  ) : null}
                  <TaskCard
                    task={task}
                    isCurrent={timer.taskId === task.id}
                    state={timer.taskId === task.id ? taskState(timer) : null}
                    now={Date.now()}
                    dragging={dragId === task.id && dragBox !== null}
                    onPointerDown={(event) => onCardPointerDown(event, task)}
                    onCancel={openCancel}
                    onDelete={setDeleteFor}
                  />
                </div>
              ))}

              {showPlaceholderAtEnd ? <div className="drop-placeholder" /> : null}

              {/* One line on a board with no tasks at all. A search that finds
                  nothing is not an empty board. */}
              {tasks.length === 0 && column.id === db.firstOpenColumn(columns) ? (
                <p className="empty">press + and write your first task.</p>
              ) : null}
            </div>
            </Fragment>
          );
        })}

        {/* nothing open to sit in front of: the draft goes at the end */}
        {namingColumn && openColumnCount >= columns.length ? (
          <div className="column column--draft">
            <div className="column__head">
              <NameField
                className="column__name-input"
                id="new-column-input"
                placeholder="column name..."
                aria-label="name the new column"
                onDone={closeNewColumn}
              />
            </div>
          </div>
        ) : null}
      </section>

      {/* the card under the pointer, lifted out of the flow */}
      {dragBox && dragId !== null ? (
        <div
          className="task-ghost"
          style={{ left: dragBox.x + "px", top: dragBox.y + "px", width: dragBox.width + "px" }}
        >
          <div className="task">
            <div className="task__head">
              <span className="task__head-label">
                {(tasks.find((task) => task.id === dragId) || {}).title}
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <dialog className="dialog" ref={cancelDialog} onClose={() => setCancelFor(null)}>
        <h2 className="dialog__title">//cancel task</h2>
        <p className="dialog__task" data-no-i18n>{cancelFor ? cancelFor.title : ""}</p>
        <label className="dialog__label" htmlFor="cancel-reason">why are you cancelling it?</label>
        <textarea
          id="cancel-reason"
          className="dialog__input"
          rows="3"
          placeholder="reason (optional)..."
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setCancelFor(null)}>keep task</button>
          <button type="button" className="btn btn--outline-danger" onClick={confirmCancel}>cancel task</button>
        </div>
      </dialog>

      <dialog className="dialog" ref={deleteDialog} onClose={() => setDeleteFor(null)}>
        <h2 className="dialog__title">//delete task</h2>
        <p className="dialog__task" data-no-i18n>{deleteFor ? deleteFor.title : ""}</p>
        <p className="dialog__hint">this removes the task for good. it cannot be undone.</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setDeleteFor(null)}>keep it</button>
          <button type="button" className="btn btn--outline-danger" onClick={confirmDelete}>delete</button>
        </div>
      </dialog>

      <dialog className="dialog" ref={deleteColumnDialog} onClose={() => setDeleteColumnFor(null)}>
        <h2 className="dialog__title">//delete column</h2>
        <p className="dialog__task" data-no-i18n>{deleteColumnFor ? deleteColumnFor.name : ""}</p>
        <p className="dialog__hint">{strandedText}</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setDeleteColumnFor(null)}>keep it</button>
          <button
            type="button"
            className="btn btn--outline-danger"
            onClick={(event) => {
              removeColumn(deleteColumnFor.id);
              setDeleteColumnFor(null);
              focusAfterDialog(event, () => document.getElementById("add-column-btn"));
            }}
          >
            delete column
          </button>
        </div>
      </dialog>
    </>
  );
}
