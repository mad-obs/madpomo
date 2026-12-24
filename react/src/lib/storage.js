/* ==========================================================================
   madpomo (React) — storage

   The same six localStorage keys as the plain-JS version, so both builds
   read and write the same data. In the plain version this file hung
   everything off a global called MP; here it is ES modules, which is the
   whole difference.
   ========================================================================== */

export const KEYS = {
  tasks: "madpomo.tasks",
  timer: "madpomo.timer",
  sessions: "madpomo.sessions",
  settings: "madpomo.settings",
  tutorial: "madpomo.tutorial",
  columns: "madpomo.columns"
};

/* Text that localStorage refused, by key. It keeps the app working from memory
   and lets the export include what the storage does not have. */
const unsaved = {};

/* True once this page is about to be replaced, by an import, a reset, or the
   browser freezing it. A tick of the clock after that point would write old
   data over the new. */
let frozen = false;

export function freeze() {
  frozen = true;
}

/* The store hears about every save, to show a message when one fails. */
let onSaveResult = null;

export function watchSaves(handler) {
  onSaveResult = handler;
  Object.keys(unsaved).forEach((key) => handler(key, false));
}

export function hasUnsaved() {
  return Object.keys(unsaved).length > 0;
}

const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

export function read(key, fallback) {
  // a value that could not be saved is still the newest one there is
  if (unsaved[key] !== undefined) return JSON.parse(unsaved[key]);

  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch (error) {
    console.warn("madpomo: could not read " + key + ", using defaults.", error);
    return fallback;
  }
}

export function write(key, value) {
  if (frozen) return;
  const text = JSON.stringify(value);
  let saved = true;

  try {
    localStorage.setItem(key, text);
    delete unsaved[key];
  } catch (error) {
    console.warn("madpomo: could not save " + key + ".", error);
    unsaved[key] = text;
    saved = false;
  }

  if (onSaveResult) onSaveResult(key, saved);
}

export function clearAll() {
  // a running clock would save itself again before the page reloads
  freeze();
  Object.values(KEYS).forEach((key) => {
    try {
      localStorage.removeItem(key);
    } catch (error) {
      console.warn("madpomo: could not clear " + key + ".", error);
    }
  });
}

/* --------------------------------------------------------------------------
   Settings
   -------------------------------------------------------------------------- */

export function defaultSettings() {
  return {
    focusMinutes: 25,
    shortBreakMinutes: 5,
    longBreakMinutes: 15,
    cycleLength: 4,
    autoStart: true,
    sound: false,
    desktopNotifications: false,
    timeFormat: "24H",
    weekStartsOn: "MON",
    noiseType: null,
    noiseVolume: 4,
    language: "EN"
  };
}

/* The same limits as the steppers in SettingsView. */
export const SETTING_LIMITS = {
  focusMinutes: [1, 90],
  shortBreakMinutes: [1, 30],
  longBreakMinutes: [1, 60],
  cycleLength: [2, 8],
  noiseVolume: [0, 10]
};

const SETTING_CHOICES = {
  timeFormat: ["24H", "12H"],
  weekStartsOn: ["MON", "SUN"],
  language: ["EN", "PT"]
};

/* Starts from the defaults, so a save written before a new setting existed
   still comes back with every field present. A value of the wrong kind keeps
   its default: one word where a number goes used to show the clock as
   NaN:NaN. */
function cleanSettings(saved) {
  const clean = defaultSettings();
  if (!isRecord(saved)) return clean;

  Object.entries(saved).forEach(([key, value]) => {
    if (SETTING_LIMITS[key]) {
      const [min, max] = SETTING_LIMITS[key];
      if (Number.isFinite(value)) clean[key] = Math.min(max, Math.max(min, Math.round(value)));
    } else if (SETTING_CHOICES[key]) {
      if (SETTING_CHOICES[key].includes(value)) clean[key] = value;
    } else if (typeof clean[key] === "boolean") {
      if (typeof value === "boolean") clean[key] = value;
    } else {
      clean[key] = value;
    }
  });

  return clean;
}

/* Sound is off at every launch. `sound` (the end-of-session tone) and
   `noiseType` (the noise that is playing) are never remembered: whatever
   localStorage says about them is ignored, which also covers saves and
   backups from before this rule. The noise volume is still a normal setting.

   This build never reloads to change view, so a page load is a launch, with
   one exception: switching language reloads on purpose. keepSound() leaves a
   note in sessionStorage for that one, good for ten seconds and read once.

   The note is taken when the module loads, not inside loadSettings, because
   React calls loadSettings more than once. */
const SOUND_KEY = "madpomo.sound";
const KEEP_SOUND_MS = 10000;
const SILENT = { sound: false, noiseType: null };

let liveSound = takeKeptSound();

function takeKeptSound() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(SOUND_KEY)) || {};
    sessionStorage.removeItem(SOUND_KEY);
    if (!(kept.keepUntil > Date.now())) return SILENT;

    return {
      sound: kept.sound === true,
      noiseType: typeof kept.noiseType === "string" ? kept.noiseType : null
    };
  } catch (error) {
    return SILENT;
  }
}

/* Call right before a reload the app does by itself. */
export function keepSound() {
  try {
    sessionStorage.setItem(
      SOUND_KEY,
      JSON.stringify({ ...liveSound, keepUntil: Date.now() + KEEP_SOUND_MS })
    );
  } catch (error) {
    console.warn("madpomo: could not carry the sound over the reload.", error);
  }
}

export function loadSettings() {
  return Object.assign(cleanSettings(read(KEYS.settings, {})), liveSound);
}

/* The stored copy always says silent; the live values stay in the store. */
export function saveSettings(settings) {
  liveSound = { sound: settings.sound, noiseType: settings.noiseType };
  write(KEYS.settings, { ...settings, ...SILENT });
}

/* --------------------------------------------------------------------------
   Columns

   A task's `status` is the id of the column it is in, which is why the four
   built-in ids are the old status names: a board saved before columns existed
   still loads. Only two kinds carry behaviour — "done" is where finish puts a
   task and what the report counts, "dropped" is where cancel puts it. Columns
   you add yourself are "open", and the four built-ins cannot be renamed or
   deleted because the rest of the app names them.
   -------------------------------------------------------------------------- */

export function defaultColumns() {
  return [
    { id: "todo", name: "to do", kind: "open", fixed: true },
    { id: "in-progress", name: "in progress", kind: "open", fixed: true },
    { id: "completed", name: "completed", kind: "done", fixed: true },
    { id: "cancelled", name: "cancelled", kind: "dropped", fixed: true }
  ];
}

export function isBuiltInColumn(id) {
  return defaultColumns().some((column) => column.id === id);
}

export function loadColumns() {
  const saved = read(KEYS.columns, null);
  const builtIn = defaultColumns();
  if (!Array.isArray(saved)) return builtIn;

  const seen = {};
  const custom = [];

  saved.forEach((column) => {
    if (!column || typeof column.id !== "string") return;
    if (isBuiltInColumn(column.id) || seen[column.id]) return;
    seen[column.id] = true;
    custom.push({
      id: column.id,
      name: typeof column.name === "string" && column.name.trim() !== "" ? column.name.trim() : "untitled",
      kind: "open",
      fixed: false
    });
  });

  return builtIn
    .filter((column) => column.kind === "open")
    .concat(custom, builtIn.filter((column) => column.kind !== "open"));
}

export function firstOpenColumn(columns) {
  const found = columns.find((column) => column.kind === "open");
  return found ? found.id : "todo";
}

/* --------------------------------------------------------------------------
   Tasks
   -------------------------------------------------------------------------- */

export function normalizeTask(task) {
  const clean = Object.assign(
    {
      id: 0,
      title: "untitled",
      dueDate: "",
      notes: "",
      subtasks: [],
      status: "todo",
      cyclesUsed: 0,
      expanded: false,
      createdAt: Date.now(),
      completedAt: null,
      cancelledAt: null,
      cancelReason: ""
    },
    task
  );

  /* These go into the page and into sums, so each one is made the type it is
     supposed to be, whatever was stored. */
  clean.id = Number.isFinite(Number(clean.id)) ? Number(clean.id) : 0;
  clean.title = asText(clean.title) || "untitled";
  clean.notes = asText(clean.notes);
  clean.dueDate = asText(clean.dueDate);
  clean.cancelReason = asText(clean.cancelReason);
  clean.status = asText(clean.status) || "todo";
  clean.cyclesUsed = Number.isFinite(Number(clean.cyclesUsed)) ? Number(clean.cyclesUsed) : 0;
  clean.expanded = clean.expanded === true;

  clean.subtasks = (Array.isArray(clean.subtasks) ? clean.subtasks : [])
    .filter(isRecord)
    .map((subtask) => ({ text: asText(subtask.text), done: subtask.done === true }));

  return clean;
}

function asText(value) {
  return value === null || value === undefined || typeof value === "object" ? "" : String(value);
}

/* A fresh install gets an empty board. This used to hand out a sample card,
   which also arrived for anyone who skipped the tour and then had to delete
   it before starting — a worse first move than typing a real task. */
export function defaultTasks() {
  return [];
}

/* The card the tour talks about. Five of its steps are about what is inside a
   card, so it carries notes and subtasks. Tour.jsx asks for this when the tour
   starts and the board is empty, which is the only time it exists. */
export function demoTask() {
  /* Written out in both languages because i18n.js leaves task titles alone.
     The notes stay empty, so the card shows its own placeholder. */
  const pt = loadSettings().language === "PT";

  return normalizeTask({
    id: 1,
    title: pt ? "tarefa 1" : "task 1",
    subtasks: [
      { text: pt ? "subtarefa 1" : "subtask 1", done: false },
      { text: pt ? "subtarefa 2" : "subtask 2", done: false }
    ]
  });
}

export function loadTasks() {
  const saved = read(KEYS.tasks, null);
  const list = Array.isArray(saved) ? saved : defaultTasks();
  return list.filter(isRecord).map(normalizeTask);
}

export function nextId(tasks) {
  return tasks.reduce((highest, task) => Math.max(highest, task.id), 0) + 1;
}

/* --------------------------------------------------------------------------
   Focus sessions — what the report is built from

   One row per focus session that actually ran. `completed` is true only when
   the clock reached 00:00.

   Two sessions cannot start in the same millisecond on the same task, so a
   repeat of that pair is a duplicate: a second tab reaching 00:00 on its own
   copy of the clock. Dropping them on read repairs a log that already has
   some, and it covers React's double-invoked effects in development too.
   -------------------------------------------------------------------------- */

export function loadSessions() {
  const saved = read(KEYS.sessions, null);
  if (!Array.isArray(saved)) return [];

  const seen = {};
  return saved.filter((session) => {
    // a row without a start or a length cannot be counted anywhere
    if (!isRecord(session)) return false;
    if (!Number.isFinite(session.startedAt) || !Number.isFinite(session.seconds)) return false;

    const key = session.startedAt + "|" + session.taskId;
    if (seen[key]) return false;
    seen[key] = true;
    return true;
  });
}

export function appendSession(session) {
  const list = loadSessions();
  const already = list.some(
    (logged) => logged.startedAt === session.startedAt && logged.taskId === session.taskId
  );
  if (already) return { list, added: false };

  const next = list.concat(session);
  write(KEYS.sessions, next);
  return { list: next, added: true };
}

/* Takes back a row that turned out not to be the end of the session: undo in
   the store. */
export function removeSession(startedAt, taskId) {
  const next = loadSessions().filter(
    (session) => session.startedAt !== startedAt || session.taskId !== taskId
  );
  write(KEYS.sessions, next);
  return next;
}

/* --------------------------------------------------------------------------
   Timer
   -------------------------------------------------------------------------- */

export function defaultTimer() {
  return {
    phase: "focus",
    cycle: 1,
    completedPomodoros: 0,
    taskId: null,
    timeLeft: null,
    isRunning: false,
    savedAt: null,
    sessionStartedAt: null,
    sessionPauses: 0,
    sessionTotal: null
  };
}

export function loadTimer() {
  const saved = Object.assign(defaultTimer(), read(KEYS.timer, {}));
  if (Number.isFinite(saved.timeLeft)) return saved;

  // no usable time in it: a first launch, or a damaged save that would show NaN
  return { ...saved, timeLeft: null, isRunning: false, sessionStartedAt: null };
}

/* The row for a pomodoro whose clock ran out while nobody was there to run it:
   the app was closed, or the computer slept through a whole phase. Counting it
   as done would be a guess, so it is logged as not finished, with the time up
   to the last second the app was seen running. */
export function logUnseen(timer, lastSeenAt) {
  if (timer.phase !== "focus" || timer.sessionStartedAt === null) return false;

  const seconds = Math.max(0, (timer.sessionTotal || 0) - Math.max(0, timer.timeLeft));
  if (seconds < 5) return false; // a misclick, not a session

  const task = loadTasks().find((t) => t.id === timer.taskId);
  return appendSession({
    id: Date.now(),
    taskId: timer.taskId,
    taskTitle: task ? task.title : "no task",
    startedAt: timer.sessionStartedAt,
    endedAt: lastSeenAt,
    seconds,
    endedBy: "app-closed",
    completed: false,
    pauses: timer.sessionPauses
  }).added;
}

/* --------------------------------------------------------------------------
   Backup files

   Same format as the plain build writes, so a file exported from either one
   imports into the other. The timer and the tutorial flag stay out of it:
   they describe this browser, not your work.

   readBackup checks the values as well as the shape, and one bad value turns
   the whole file down. Importing the rest would replace good data with half of
   it. A missing field is fine: older files have fewer of them, and the loaders
   above fill those in.
   -------------------------------------------------------------------------- */

export const BACKUP_VERSION = 1;

/* The four keys a backup carries, in the order the summary names them. */
const BACKUP_PARTS = [
  { key: "tasks", list: true, one: "task", many: "tasks" },
  { key: "sessions", list: true, one: "pomodoro", many: "pomodoros" },
  { key: "columns", list: true, one: "column", many: "columns" },
  { key: "settings", list: false, many: "settings" }
];

const missing = (value) => value === undefined || value === null;
const isText = (value) => missing(value) || typeof value === "string";
const isNumber = (value) => missing(value) || Number.isFinite(value);
const isFlag = (value) => missing(value) || typeof value === "boolean";

const BACKUP_CHECKS = {
  tasks: (task) =>
    isRecord(task) &&
    Number.isFinite(task.id) &&
    [task.title, task.notes, task.dueDate, task.status, task.cancelReason].every(isText) &&
    [task.cyclesUsed, task.createdAt, task.completedAt, task.cancelledAt].every(isNumber) &&
    isFlag(task.expanded) &&
    (missing(task.subtasks) ||
      (Array.isArray(task.subtasks) &&
        task.subtasks.every((subtask) => isRecord(subtask) && isText(subtask.text) && isFlag(subtask.done)))),
  sessions: (session) =>
    isRecord(session) &&
    Number.isFinite(session.startedAt) &&
    Number.isFinite(session.seconds) &&
    [session.taskId, session.endedAt, session.pauses].every(isNumber) &&
    [session.taskTitle, session.endedBy].every(isText) &&
    isFlag(session.completed),
  columns: (column) => isRecord(column) && typeof column.id === "string" && isText(column.name),
  settings: (settings) =>
    Object.entries(settings).every(([key, value]) => {
      if (missing(value)) return true;
      if (SETTING_LIMITS[key]) return Number.isFinite(value);
      if (SETTING_CHOICES[key]) return SETTING_CHOICES[key].includes(value);
      if (typeof defaultSettings()[key] === "boolean") return typeof value === "boolean";
      return true;
    })
};

/* Returns { ok: true, data, summary } or { ok: false, error }, where `error`
   is a sentence meant to be shown as it is. */
export function readBackup(text) {
  let parsed;

  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: "that file is not valid JSON." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || parsed.app !== "madpomo") {
    return { ok: false, error: "that file is not a madpomo backup." };
  }

  if (typeof parsed.version === "number" && parsed.version > BACKUP_VERSION) {
    return { ok: false, error: "that backup was written by a newer version of madpomo than this one." };
  }

  const data = {};
  const summary = [];
  let damaged = null;

  BACKUP_PARTS.forEach((part) => {
    const value = parsed[part.key];
    if (value === undefined || value === null) return;

    // a missing key is fine: an older file restores the parts it does have
    const check = BACKUP_CHECKS[part.key];
    const good = part.list ? Array.isArray(value) && value.every(check) : isRecord(value) && check(value);

    if (!good) {
      damaged = damaged || part.many;
      return;
    }

    data[part.key] = value;
    summary.push(part.list ? value.length + " " + (value.length === 1 ? part.one : part.many) : part.many);
  });

  if (damaged) {
    return { ok: false, error: "the " + damaged + " in that backup are damaged. nothing was imported." };
  }

  if (Object.keys(data).length === 0) {
    return { ok: false, error: "that backup has no madpomo data in it." };
  }

  return { ok: true, data, summary: summary.join(", ") };
}

/* Replaces what is stored with what the file holds, or changes nothing and
   returns false: if one part does not fit, the parts already written are put
   back. The timer is cleared
   rather than left alone: a backup has no clock in it, and a clock carried
   over from different data would be counting against a task that is not on
   this board any more. The caller reloads the page straight after. */
export function applyBackup(data) {
  const before = {};

  try {
    Object.keys(data).forEach((key) => {
      const old = localStorage.getItem(KEYS[key]);
      localStorage.setItem(KEYS[key], JSON.stringify(data[key]));
      before[key] = old;   // only what was really replaced
    });
    localStorage.removeItem(KEYS.timer);
  } catch (error) {
    console.warn("madpomo: could not import the backup.", error);

    // everything out first, so the old values have their room back
    Object.keys(before).forEach((key) => localStorage.removeItem(KEYS[key]));
    Object.keys(before).forEach((key) => {
      if (before[key] !== null) localStorage.setItem(KEYS[key], before[key]);
    });
    return false;
  }

  freeze();
  return true;
}

/* Writes the backup file and hands it to the browser as a download. It is
   given the live state, so it still has everything when the storage is what
   broke. */
export function exportData({ settings, columns, tasks, sessions }) {
  const payload = {
    app: "madpomo",
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings,
    columns,
    tasks,
    sessions
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const today = new Date();
  const two = (value) => String(value).padStart(2, "0");
  const stamp = today.getFullYear() + "-" + two(today.getMonth() + 1) + "-" + two(today.getDate());

  const link = document.createElement("a");
  link.href = url;
  link.download = "madpomo-" + stamp + ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/* The browser can keep a whole page frozen and bring it back with the back
   button, with data that other windows have changed since. It saves nothing
   and loads again. */
window.addEventListener("pagehide", (event) => {
  if (event.persisted) freeze();
});

window.addEventListener("pageshow", (event) => {
  if (!event.persisted) return;
  keepSound();
  window.location.reload();
});
