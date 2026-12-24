/* One task card. In the plain-JS build this was a template string plus a lot
   of replaceWith() surgery to turn a label into an input; here the card just
   renders an input when it is being edited, which is the clearest difference
   between the two versions. */

import { useEffect, useRef, useState } from "react";
import { useMadpomo } from "../store.jsx";
import { deadline, formatDate, formatTime, pad2, TASK_STATE_LABELS } from "../lib/stats.js";

function dueDateText(task, settings) {
  if (!task.dueDate) return "not set";
  const parsed = new Date(task.dueDate);
  if (Number.isNaN(parsed.getTime())) return task.dueDate; // free text from an old save
  return formatDate(parsed) + " | " + formatTime(parsed, settings);
}

function dueDateInputValue(task) {
  const parsed = new Date(task.dueDate);
  if (!task.dueDate || Number.isNaN(parsed.getTime())) return "";
  return (
    parsed.getFullYear() +
    "-" + pad2(parsed.getMonth() + 1) +
    "-" + pad2(parsed.getDate()) +
    "T" + pad2(parsed.getHours()) +
    ":" + pad2(parsed.getMinutes())
  );
}

// an open list has the keyboard on one of its options
const byKeyboard = (control) => control.matches(":focus-visible, :has(:focus-visible)");

/* In a browser that draws its own list, an arrow key on the closed one picks
   the next column at once, which would move the card one column per press. So
   the arrows open the list, as they do in Chrome and Edge. */
function openWithArrows(event) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  if (event.target !== event.currentTarget || !event.currentTarget.showPicker) return;
  if (CSS.supports("appearance", "base-select")) return;
  event.preventDefault();
  event.currentTarget.showPicker();
}

const FIELD_LABELS = { title: "task title", due: "due date", notes: "description" };

/* `state` is what the clock is doing with this task: "focus", "paused",
   "break", or null (taskState in stats.js). */
export default function TaskCard({ task, isCurrent, state, now, onCancel, onDelete, onPointerDown, dragging }) {
  const { settings, updateTask, setTaskStatus, focusTask, removeSubtask, columns } = useMadpomo();
  const [editing, setEditing] = useState(null); // "title" | "notes" | "due" | number (subtask index)
  const [draft, setDraft] = useState("");
  const [newSubtask, setNewSubtask] = useState(null);

  /* ---- keyboard focus --------------------------------------------------
     Swapping text for a field, or moving the card to another column, takes
     the focused element off the page and drops the keyboard at the top of it.
     So the control to go back to is named, and focused after the render.
     --------------------------------------------------------------------- */

  const cardRef = useRef(null);
  const [focusNext, setFocusNext] = useState(null);

  useEffect(() => {
    if (focusNext === null) return;
    const control = cardRef.current && cardRef.current.querySelector('[data-focus="' + focusNext + '"]');
    if (control) control.focus();
    setFocusNext(null);
  }, [focusNext]);

  /* In another column this card is a new component, so its state is gone and
     the page is asked instead. Only for the keyboard: after a mouse or a
     finger nothing should move, and scrolling to the card would slide a phone
     to another column. */
  function keepFocus(event, control = ".task__head-label") {
    if (!byKeyboard(event.currentTarget)) return;
    requestAnimationFrame(() => {
      const next = document.querySelector('.task[data-id="' + task.id + '"] ' + control);
      if (next) next.focus();
    });
  }

  /* The same rules as dragging: cancelled asks why first, completed offers an
     undo. Until the reason is given the list still shows the old column,
     because React puts back a value that did not change. */
  function moveTo(event, status, control) {
    if (status === "cancelled") {
      // the window gives the keyboard back to whatever had it, and an option of
      // a list that closed cannot take it
      event.currentTarget.focus();
      onCancel(task);
      return;
    }
    keepFocus(event, control);
    setTaskStatus(task.id, status);
  }

  const done = task.status === "completed" || task.status === "cancelled";
  const due = deadline(task, settings, now);
  const late = due !== null && due.late;

  function startEdit(field, value) {
    setEditing(field);
    setDraft(value);
  }

  function commit() {
    const value = draft.trim();

    if (editing === "title" && value !== "") updateTask(task.id, { title: value });
    if (editing === "notes") updateTask(task.id, { notes: value });
    if (editing === "due") {
      updateTask(task.id, { dueDate: value === "" ? "" : new Date(value).toISOString() });
    }
    if (typeof editing === "number" && value !== "") {
      updateTask(task.id, {
        subtasks: task.subtasks.map((s, i) => (i === editing ? { ...s, text: value } : s))
      });
    }

    setEditing(null);
  }

  /* Enter keeps the text, Escape puts the old one back. A description has
     lines in it, so there Enter is a new line and leaving the field saves. */
  function onEditKey(event) {
    const keep = event.key === "Enter" && editing !== "notes";
    if (event.key !== "Escape" && !keep) return;
    event.preventDefault();
    setFocusNext(String(editing));
    if (keep) commit();
    else setEditing(null);
  }

  function toggleSubtask(index) {
    updateTask(task.id, {
      subtasks: task.subtasks.map((s, i) => (i === index ? { ...s, done: !s.done } : s))
    });
  }

  function addSubtask() {
    const text = (newSubtask || "").trim();
    if (text !== "") updateTask(task.id, { subtasks: task.subtasks.concat({ text, done: false }) });
    setNewSubtask(null);
  }

  return (
    <div
      className={
        "task" +
        (task.expanded ? " task--open" : "") +
        (state === "focus" ? " task--running" : "") +
        (dragging ? " task--dragging" : "")
      }
      data-id={task.id}
      ref={cardRef}
      onPointerDown={onPointerDown}
    >
      {/* keyed: i18n.js rewrites the text node, and a new one is the way React
          gets to write it again */}
      {state ? <p key={state} className="task__state">{TASK_STATE_LABELS[state]}</p> : null}

      <div className="task__head">
        {editing === "title" ? (
          <input
            type="text"
            className="task__head-input"
            aria-label={FIELD_LABELS.title}
            value={draft}
            autoFocus
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={onEditKey}
          />
        ) : (
          <button
            type="button"
            className="text-btn task__head-label"
            data-focus="title"
            aria-expanded={task.expanded}
            onClick={() => (task.expanded ? startEdit("title", task.title) : updateTask(task.id, { expanded: true }))}
          >
            {task.title}
          </button>
        )}

        {/* phone only: the one spot on the card whose drags move it instead
            of scrolling the column (mobile.css) */}
        <span className="task__grip" data-grip aria-hidden="true">::</span>

        {task.expanded ? (
          <div className="task__actions">
            <button
              type="button"
              className="btn btn--icon btn--minimize"
              aria-label="minimize task"
              onClick={() => {
                updateTask(task.id, { expanded: false });
                setFocusNext("title");   // this button is about to disappear
              }}
            >
              _
            </button>
          </div>
        ) : null}
      </div>

      {due && !task.expanded ? (
        <p key={due.text} className={"task__deadline" + (late ? " task__deadline--late" : "")}>{due.text}</p>
      ) : null}

      {task.expanded ? (
        <div className="task__body">
          {editing === "due" ? (
            <input
              type="datetime-local"
              className="task__due-input"
              aria-label={FIELD_LABELS.due}
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={onEditKey}
            />
          ) : (
            <button
              type="button"
              className={"text-btn task__due" + (task.dueDate ? "" : " task__due--empty") + (late ? " task__due--late" : "")}
              data-focus="due"
              onClick={() => startEdit("due", dueDateInputValue(task))}
            >
              {/* one string, so i18n.js sees the whole line and not two halves */}
              {(late ? "late: " : "due date: ") + dueDateText(task, settings)}
            </button>
          )}

          {task.status === "cancelled" && task.cancelReason ? (
            <p className="task__reason">{`cancelled: ${task.cancelReason}`}</p>
          ) : null}

          {editing === "notes" ? (
            <textarea
              className="task__notes-input"
              aria-label={FIELD_LABELS.notes}
              value={draft}
              autoFocus
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commit}
              onKeyDown={onEditKey}
            />
          ) : (
            /* Not a <button>: text inside one cannot be selected, and people
               copy out of their notes. data-app-text: the placeholder is the
               app's text, so i18n.js may translate it. */
            <p
              className="task__notes"
              role="button"
              tabIndex={0}
              data-focus="notes"
              data-app-text={task.notes === "" ? "" : undefined}
              key={task.notes === "" ? "empty" : "written"}
              onClick={() => startEdit("notes", task.notes)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                startEdit("notes", task.notes);
              }}
            >
              {task.notes === "" ? "add your task description here..." : task.notes}
            </p>
          )}

          <ul className="checklist">
            {task.subtasks.map((subtask, index) => (
              <li key={index} className="checklist__item">
                <button
                  type="button"
                  className="text-btn checklist__item-box"
                  role="checkbox"
                  aria-checked={subtask.done}
                  aria-label={subtask.text}
                  data-no-i18n
                  onClick={() => toggleSubtask(index)}
                >
                  {subtask.done ? "[x]" : "[ ]"}
                </button>

                {editing === index ? (
                  <input
                    type="text"
                    className="search__input"
                    aria-label="subtask title"
                    value={draft}
                    autoFocus
                    onChange={(e) => setDraft(e.target.value)}
                    onBlur={commit}
                    onKeyDown={onEditKey}
                  />
                ) : (
                  <button
                    type="button"
                    className="text-btn checklist__item-label"
                    data-focus={index}
                    onClick={() => startEdit(index, subtask.text)}
                  >
                    {subtask.text}
                  </button>
                )}

                <button
                  type="button"
                  className="text-btn subtask__delete"
                  aria-label="delete subtask"
                  onClick={() => {
                    removeSubtask(task.id, index);
                    setFocusNext("add-subtask");
                  }}
                >
                  x
                </button>
              </li>
            ))}

            {newSubtask === null ? (
              <li className="checklist__item checklist__item--ghost" onClick={() => setNewSubtask("")}>
                <button
                  type="button"
                  className="text-btn checklist__item-label"
                  data-focus="add-subtask"
                  data-app-text
                >
                  + add subtask
                </button>
              </li>
            ) : (
              <li className="checklist__item">
                <input
                  type="text"
                  className="search__input"
                  placeholder="subtask title..."
                  aria-label="subtask title"
                  value={newSubtask}
                  autoFocus
                  onChange={(e) => setNewSubtask(e.target.value)}
                  onBlur={addSubtask}
                  onKeyDown={(e) => {
                    if (e.key !== "Enter" && e.key !== "Escape") return;
                    e.preventDefault();
                    if (e.key === "Enter") addSubtask();
                    else setNewSubtask(null);
                    setFocusNext("add-subtask");
                  }}
                />
              </li>
            )}
          </ul>

          {task.cyclesUsed > 0 ? (
            <p className="task__cycles">
              {`${task.cyclesUsed} pomodoro${task.cyclesUsed === 1 ? "" : "s"} done`}
            </p>
          ) : null}

          {/* Phone only. A column you have to swipe to cannot be dragged
              onto, so moving a card across the board is a tap on the column
              you want. Cancelling still goes through its dialog, because the
              report wants a reason for it. */}
          <div className="task__move">
            <p className="task__move-label">move to</p>
            <div className="task__move-chips">
              {columns
                .filter((column) => column.id !== task.status)
                .map((column) => (
                  <button
                    key={column.id}
                    type="button"
                    className="btn task__move-chip"
                    data-status={column.id}
                    onClick={(event) => moveTo(event, column.id)}
                  >
                    {column.name}
                  </button>
                ))}
            </div>
          </div>

          {/* The same on a desktop, as a list. */}
          <label className="task__column">
            <span className="task__column-label">column</span>
            <select
              className="task__column-select"
              value={task.status}
              onChange={(event) => moveTo(event, event.target.value, ".task__column-select")}
              onKeyDown={openWithArrows}
            >
              {columns.map((column) => (
                <option key={column.id} className="task__column-option" value={column.id} data-status={column.id}>
                  {column.name}
                </option>
              ))}
            </select>
          </label>

          <div className="task__footer">
            {done ? (
              <button
                type="button"
                className="btn"
                onClick={(event) => {
                  keepFocus(event);
                  setTaskStatus(task.id, "todo");
                }}
              >
                reopen
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={isCurrent}
                  onClick={(event) => {
                    keepFocus(event);
                    focusTask(task.id);
                  }}
                >
                  focus
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={(event) => {
                    keepFocus(event);
                    setTaskStatus(task.id, "completed");
                  }}
                >
                  finish
                </button>
              </>
            )}

            {task.status === "cancelled" ? (
              <button type="button" className="btn btn--outline-danger" onClick={() => onDelete(task)}>
                delete
              </button>
            ) : (
              <button type="button" className="btn btn--outline-danger" onClick={() => onCancel(task)}>
                cancel
              </button>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
