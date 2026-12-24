/* ==========================================================================
   madpomo — storage layer

   Loaded first on every page. Everything shared between pages hangs off one
   global object (MP) instead of a dozen loose variables, so the other script
   files can talk to each other without clashing.

   Six localStorage keys:
     madpomo.tasks     the board
     madpomo.timer     the timer's current phase / cycle / remaining time
     madpomo.sessions  the log of focus sessions (what the report is built on)
     madpomo.settings  user preferences
     madpomo.tutorial  whether the first-run tour has been offered
     madpomo.columns   the board's columns, including any you add yourself
   ========================================================================== */

window.MP = window.MP || {};

MP.KEYS = {
  tasks: "madpomo.tasks",
  timer: "madpomo.timer",
  sessions: "madpomo.sessions",
  settings: "madpomo.settings",
  tutorial: "madpomo.tutorial",
  columns: "madpomo.columns"
};

/* Text that localStorage refused, by key. It keeps the app working from memory
   and lets the export in shell.js include what the storage does not have. */
MP.unsaved = {};

/* True once this page is about to be replaced, by an import, a reset, or the
   browser freezing it. A tick of the clock after that point would write old
   data over the new. */
MP.frozen = false;

/* Read + parse one key. Returns `fallback` when the key is missing or the
   stored text is not valid JSON, so a corrupted save can never break a page. */
MP.read = function (key, fallback) {
  // a value that could not be saved is still the newest one there is
  if (MP.unsaved[key] !== undefined) return JSON.parse(MP.unsaved[key]);

  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch (error) {
    console.warn("madpomo: could not read " + key + ", using defaults.", error);
    return fallback;
  }
};

MP.write = function (key, value) {
  if (MP.frozen) return false;
  const text = JSON.stringify(value);

  try {
    localStorage.setItem(key, text);
    delete MP.unsaved[key];
    if (MP.onSaveResult) MP.onSaveResult(key, true);
    return true;
  } catch (error) {
    console.warn("madpomo: could not save " + key + ".", error);
    MP.unsaved[key] = text;
    if (MP.onSaveResult) MP.onSaveResult(key, false);
    return false;
  }
};

/* --------------------------------------------------------------------------
   Settings
   -------------------------------------------------------------------------- */

MP.defaultSettings = function () {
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
};

/* The same limits as the steppers on the settings page. */
MP.SETTING_LIMITS = {
  focusMinutes: [1, 90],
  shortBreakMinutes: [1, 30],
  longBreakMinutes: [1, 60],
  cycleLength: [2, 8],
  noiseVolume: [0, 10]
};

MP.SETTING_CHOICES = {
  timeFormat: ["24H", "12H"],
  weekStartsOn: ["MON", "SUN"],
  language: ["EN", "PT"]
};

/* Starts from the defaults, so a save written before a new setting existed
   still comes back with every field present. A value of the wrong kind keeps
   its default: one word where a number goes used to show the clock as
   NaN:NaN. */
MP.cleanSettings = function (saved) {
  const clean = MP.defaultSettings();
  if (!MP.isRecord(saved)) return clean;

  Object.keys(saved).forEach(function (key) {
    const value = saved[key];

    if (MP.SETTING_LIMITS[key]) {
      const limits = MP.SETTING_LIMITS[key];
      if (Number.isFinite(value)) {
        clean[key] = Math.min(limits[1], Math.max(limits[0], Math.round(value)));
      }
    } else if (MP.SETTING_CHOICES[key]) {
      if (MP.SETTING_CHOICES[key].indexOf(value) !== -1) clean[key] = value;
    } else if (typeof clean[key] === "boolean") {
      if (typeof value === "boolean") clean[key] = value;
    } else {
      clean[key] = value;
    }
  });

  return clean;
};

MP.isRecord = function (value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
};

MP.settings = MP.cleanSettings(MP.read(MP.KEYS.settings, {}));

/* --------------------------------------------------------------------------
   Sound is off at every launch

   `sound` (the end-of-session tone) and `noiseType` (the noise that is
   playing) are never remembered. Whatever localStorage says about them is
   ignored, which also covers saves and backups from before this rule. The
   noise volume makes no sound by itself, so it is still a normal setting.

   Moving between the four pages reloads the app without being a launch, so
   the two values travel in sessionStorage. That alone is not proof: a browser
   restoring its tabs restores sessionStorage too. So they are only believed
   when this page was reached from inside the app:

     - keepSound() was called a moment ago: a link, or our own reload
     - or the browser says a page of this app was here just before this one,
       which is what the back button looks like

   A refresh is neither, so F5 starts silent as well.
   -------------------------------------------------------------------------- */

MP.SOUND_KEY = "madpomo.sound";
MP.KEEP_SOUND_MS = 10000;

MP.readSound = function () {
  try {
    return JSON.parse(sessionStorage.getItem(MP.SOUND_KEY)) || {};
  } catch (error) {
    return {};
  }
};

MP.writeSound = function (keepUntil) {
  try {
    sessionStorage.setItem(MP.SOUND_KEY, JSON.stringify({
      sound: MP.settings.sound,
      noiseType: MP.settings.noiseType,
      keepUntil: keepUntil || 0
    }));
  } catch (error) {
    console.warn("madpomo: could not carry the sound over to the next page.", error);
  }
};

/* Call right before leaving for another page of the app. */
MP.keepSound = function () {
  MP.writeSound(Date.now() + MP.KEEP_SOUND_MS);
};

MP.isSameVisit = function (saved) {
  if (saved.keepUntil > Date.now()) return true;

  const entry = performance.getEntriesByType("navigation")[0];
  if (!entry || entry.type === "reload") return false;

  const activation = window.navigation && window.navigation.activation;
  return Boolean(activation && activation.from);
};

MP.takeSound = function (saved) {
  MP.settings.sound = saved.sound === true;
  MP.settings.noiseType = typeof saved.noiseType === "string" ? saved.noiseType : null;
};

(function () {
  const saved = MP.readSound();
  MP.takeSound(MP.isSameVisit(saved) ? saved : {});
  MP.writeSound();
})();

/* Back and forward can bring a page back frozen, exactly as it was left, with
   settings, tasks and a clock that other pages have changed since. Its first
   save would put the old values back, so it saves nothing and loads again. */
window.addEventListener("pagehide", function (event) {
  if (event.persisted) MP.frozen = true;
});

window.addEventListener("pageshow", function (event) {
  if (!event.persisted) return;
  MP.takeSound(MP.readSound());
  MP.keepSound();
  window.location.reload();
});

document.addEventListener("click", function (event) {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;

  const link = event.target.closest("a[href]");
  if (link && !link.target) MP.keepSound();
});

/* The stored copy always says silent; the live values stay in MP.settings. */
MP.saveSettings = function () {
  MP.write(MP.KEYS.settings, Object.assign({}, MP.settings, { sound: false, noiseType: null }));
  MP.writeSound();
};

/* --------------------------------------------------------------------------
   Tasks
   -------------------------------------------------------------------------- */

/* A fresh install gets an empty board. This used to hand out a sample card,
   which also arrived for anyone who skipped the tour and then had to delete
   it before starting — a worse first move than typing a real task. */
MP.defaultTasks = function () {
  return [];
};

/* The card the tour talks about. Five of its steps are about what is inside a
   card, so it carries notes and subtasks. tutorial.js asks for this when the
   tour starts and the board is empty, which is the only time it exists. */
MP.demoTask = function () {
  /* Written out in both languages because i18n.js leaves task titles alone.
     The notes stay empty, so the card shows its own placeholder. */
  const pt = MP.settings.language === "PT";

  return {
    id: 1,
    title: pt ? "tarefa 1" : "task 1",
    dueDate: "",
    notes: "",
    subtasks: [
      { text: pt ? "subtarefa 1" : "subtask 1", done: false },
      { text: pt ? "subtarefa 2" : "subtask 2", done: false }
    ],
    status: "todo",
    cyclesUsed: 0,
    expanded: false
  };
};

MP.normalizeTask = function (task) {
  const clean = Object.assign({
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
  }, task);

  /* The board puts these straight into the page and into sums, so each one is
     made the type it is supposed to be, whatever was stored. */
  clean.id = Number.isFinite(Number(clean.id)) ? Number(clean.id) : 0;
  clean.title = MP.asText(clean.title) || "untitled";
  clean.notes = MP.asText(clean.notes);
  clean.dueDate = MP.asText(clean.dueDate);
  clean.cancelReason = MP.asText(clean.cancelReason);
  clean.status = MP.asText(clean.status) || "todo";
  clean.cyclesUsed = Number.isFinite(Number(clean.cyclesUsed)) ? Number(clean.cyclesUsed) : 0;
  clean.expanded = clean.expanded === true;

  clean.subtasks = (Array.isArray(clean.subtasks) ? clean.subtasks : [])
    .filter(MP.isRecord)
    .map(function (subtask) {
      return { text: MP.asText(subtask.text), done: subtask.done === true };
    });

  return clean;
};

MP.asText = function (value) {
  return value === null || value === undefined || typeof value === "object" ? "" : String(value);
};

MP.loadTasks = function () {
  const saved = MP.read(MP.KEYS.tasks, null);
  const list = Array.isArray(saved) ? saved : MP.defaultTasks();
  return list.filter(MP.isRecord).map(MP.normalizeTask);
};

/* One shared array for the whole page: the board edits it, the timer reads
   task titles out of it, the sidebar counts it. Always changed in place and
   never swapped for another array, because app.js holds on to this one. */
MP.tasks = MP.loadTasks();

MP.saveTasks = function (list) {
  MP.write(MP.KEYS.tasks, list === undefined ? MP.tasks : list);
};

MP.freeTaskId = function () {
  return MP.tasks.reduce(function (highest, task) {
    return Math.max(highest, task.id);
  }, 0) + 1;
};

MP.nextTaskId = MP.freeTaskId();

/* --------------------------------------------------------------------------
   Columns

   A task's `status` is the id of the column it sits in, which is why the four
   built-in ids are the four old status names: a board saved before columns
   existed still loads.

   `kind` is what a column means, and only two kinds carry behaviour: "done"
   is where finish puts a task and what the report counts, "dropped" is where
   cancel puts it. Columns you add yourself are "open" — somewhere for work to
   live, counted nowhere. The four built-ins are fixed: the rest of the app
   names them, so they cannot be renamed or deleted.
   -------------------------------------------------------------------------- */

MP.defaultColumns = function () {
  return [
    { id: "todo", name: "to do", kind: "open", fixed: true },
    { id: "in-progress", name: "in progress", kind: "open", fixed: true },
    { id: "completed", name: "completed", kind: "done", fixed: true },
    { id: "cancelled", name: "cancelled", kind: "dropped", fixed: true }
  ];
};

MP.isBuiltInColumn = function (id) {
  return MP.defaultColumns().some(function (column) {
    return column.id === id;
  });
};

/* Whatever was stored, the four built-ins come back intact and "done" and
   "dropped" stay at the end — otherwise finish and cancel would have nowhere
   to put a task. Only the custom columns in between are really restored. */
MP.loadColumns = function () {
  const saved = MP.read(MP.KEYS.columns, null);
  const builtIn = MP.defaultColumns();
  if (!Array.isArray(saved)) return builtIn;

  const seen = {};
  const custom = [];

  saved.forEach(function (column) {
    if (!column || typeof column.id !== "string") return;
    if (MP.isBuiltInColumn(column.id) || seen[column.id]) return;
    seen[column.id] = true;
    custom.push({
      id: column.id,
      name: typeof column.name === "string" && column.name.trim() !== "" ? column.name.trim() : "untitled",
      kind: "open",
      fixed: false
    });
  });

  const open = builtIn.filter(function (column) { return column.kind === "open"; });
  const closed = builtIn.filter(function (column) { return column.kind !== "open"; });

  return open.concat(custom, closed);
};

MP.columns = MP.loadColumns();


MP.saveColumns = function (list) {
  if (list) MP.columns = list;
  MP.write(MP.KEYS.columns, MP.columns);
};

MP.columnById = function (id) {
  return MP.columns.find(function (column) {
    return column.id === id;
  }) || null;
};

/* Where tasks go when the column they were in is deleted. */
MP.firstOpenColumn = function () {
  const found = MP.columns.find(function (column) {
    return column.kind === "open";
  });
  return found ? found.id : "todo";
};

/* A task whose column no longer exists would render nowhere, so it is put
   back in the first open column instead of quietly vanishing. This is what
   catches an import from a board that had columns the current one does not. */
MP.repairTaskColumns = function () {
  const known = {};
  MP.columns.forEach(function (column) {
    known[column.id] = true;
  });

  let moved = 0;
  const fallback = MP.firstOpenColumn();

  MP.tasks.forEach(function (task) {
    if (known[task.status]) return;
    task.status = fallback;
    moved = moved + 1;
  });

  if (moved > 0) MP.saveTasks();
  return moved;
};

MP.repairTaskColumns();

/* --------------------------------------------------------------------------
   Focus sessions — the report's raw data

   One entry per focus session that actually ran:
     { id, taskId, taskTitle, startedAt, endedAt, seconds, completed, pauses }

   `completed` is true only when the clock reached 00:00. A session abandoned
   by taking an early break, resetting, or finishing the task counts as
   started-but-not-finished, which is what "follow-through" measures.
   -------------------------------------------------------------------------- */

/* Two sessions cannot start in the same millisecond on the same task, so a
   repeat of that pair is a duplicate — written by a second tab that had the
   board open and reached 00:00 on its own copy of the clock. Dropping them on
   read repairs a log that already has some. */
MP.loadSessions = function () {
  const saved = MP.read(MP.KEYS.sessions, null);
  if (!Array.isArray(saved)) return [];

  const seen = {};
  return saved.filter(function (session) {
    // a row without a start or a length cannot be counted anywhere
    if (!MP.isRecord(session)) return false;
    if (!Number.isFinite(session.startedAt) || !Number.isFinite(session.seconds)) return false;

    const key = session.startedAt + "|" + session.taskId;
    if (seen[key]) return false;
    seen[key] = true;
    return true;
  });
};

MP.saveSessions = function (list) {
  MP.write(MP.KEYS.sessions, list);
};

MP.logSession = function (session) {
  const list = MP.loadSessions();
  list.push(session);
  MP.saveSessions(list);
  return list;
};

/* Takes back a row that turned out not to be the end of the session: undo in
   timer.js. */
MP.removeSession = function (startedAt, taskId) {
  MP.saveSessions(MP.loadSessions().filter(function (session) {
    return session.startedAt !== startedAt || session.taskId !== taskId;
  }));
};

/* Messages at the bottom of the page. shell.js draws them, and it loads after
   this file and the timer, so anything said before then waits here. */
MP.waitingNotices = [];

MP.notice = function (message) {
  MP.waitingNotices.push(message);
};

MP.hideUndo = function () {};

/* Is this key press a shortcut, and this one? Not while something is being
   typed, not behind a dialog, and not as part of a browser shortcut. */
MP.isShortcut = function (event, key) {
  if (event.key.toLowerCase() !== key) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return false;
  if (event.target.closest && event.target.closest("input:not([type=checkbox]):not([type=range]), textarea, select")) return false;
  return document.querySelector("dialog[open]") === null;
};

/* For text that never reaches the page, where i18n.js would find it: a
   notification or an alert. Without i18n.js it stays in English. */
MP.translate = function (text) {
  return MP.i18n ? MP.i18n.translate(text) : text;
};

/* --------------------------------------------------------------------------
   System notifications. In one place because the welcome window, the settings
   and the clock all need them.
   -------------------------------------------------------------------------- */

MP.NOTIFICATIONS_BLOCKED =
  "notifications are blocked for madpomo. allow them in your browser or system settings.";

MP.canNotify = function () {
  return "Notification" in window;
};

/* Only call this from a click: a browser ignores or punishes a page that asks
   by itself. Answers "granted", "denied" or "default" (closed unanswered). */
MP.askToNotify = function () {
  if (!MP.canNotify()) return Promise.resolve("denied");
  if (Notification.permission !== "default") return Promise.resolve(Notification.permission);
  return Notification.requestPermission();
};

/* Chrome on Android refuses `new Notification()` and only takes them from the
   service worker. */
MP.showNotification = function (title, body) {
  try {
    new Notification(title, { body: body });
  } catch (error) {
    if (!("serviceWorker" in navigator)) throw error;
    navigator.serviceWorker.ready.then(function (worker) {
      return worker.showNotification(title, { body: body, icon: "icon-192.png" });
    }).catch(function (reason) {
      console.warn("madpomo: could not show a notification.", reason);
    });
  }
};

/* Called by any page after it changes stored data, so the shared sidebar
   numbers never go stale. shell.js installs the real listener. */
MP.dataChangedHandlers = [];

MP.onDataChanged = function (handler) {
  MP.dataChangedHandlers.push(handler);
};

MP.dataChanged = function () {
  MP.dataChangedHandlers.forEach(function (handler) {
    try {
      handler();
    } catch (error) {
      console.warn("madpomo: a refresh handler failed.", error);
    }
  });
};

/* --------------------------------------------------------------------------
   Another window saved something

   Every save writes a whole list, so a window working from an old copy would
   put back what the other one had just changed. When another window saves,
   this one reads everything again. It waits a moment first, because an import
   or a deleted column arrives as several saves in a row, and tasks read
   without their columns would be moved out of them.

   Existing task objects are updated rather than replaced, so an edit that is
   open in this window still saves into the right card.
   -------------------------------------------------------------------------- */

MP.reload = function () {
  if (MP.frozen || Object.keys(MP.unsaved).length > 0) return;

  const sound = { sound: MP.settings.sound, noiseType: MP.settings.noiseType };
  Object.assign(MP.settings, MP.cleanSettings(MP.read(MP.KEYS.settings, {})), sound);
  MP.columns = MP.loadColumns();

  const known = {};
  MP.tasks.forEach(function (task) { known[task.id] = task; });

  const fresh = MP.loadTasks().map(function (task) {
    return known[task.id] ? Object.assign(known[task.id], task) : task;
  });
  MP.tasks.splice.apply(MP.tasks, [0, MP.tasks.length].concat(fresh));
  MP.nextTaskId = Math.max(MP.nextTaskId, MP.freeTaskId());

  MP.repairTaskColumns();
  MP.dataChanged();
};

(function () {
  let waiting = null;

  function reloadNow() {
    clearTimeout(waiting);
    waiting = null;
    MP.reload();
  }

  function reloadSoon() {
    clearTimeout(waiting);
    waiting = setTimeout(reloadNow, 60);
  }

  /* The clock calls this before each tick. A hidden window's timeouts are held
     back for up to a second, and a session ending in that second would save
     the old list over the new one. */
  MP.reloadIfWaiting = function () {
    if (waiting !== null) reloadNow();
  };

  window.addEventListener("storage", function (event) {
    // the clock is saved every second, and each window keeps its own
    if (event.key === MP.KEYS.timer || event.key === MP.KEYS.tutorial) return;
    reloadSoon();
  });

  /* A window the browser put to sleep may have missed those messages. */
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") reloadSoon();
  });
})();

/* --------------------------------------------------------------------------
   Backup files

   Export writes one JSON file holding four of the six keys. The timer and the
   tutorial flag are left out on purpose: they describe this browser, not your
   work. Import is the way back in — without it an export is a file nothing can
   read, which is no backup at all.

   readBackup checks the values as well as the shape, and one bad value turns
   the whole file down. Importing the rest would replace good data with half of
   it. A missing field is fine: older files have fewer of them, and the loaders
   above fill those in.
   -------------------------------------------------------------------------- */

MP.BACKUP_VERSION = 1;

/* The four keys a backup carries, in the order the summary names them. */
MP.BACKUP_PARTS = [
  { key: "tasks", list: true, one: "task", many: "tasks" },
  { key: "sessions", list: true, one: "pomodoro", many: "pomodoros" },
  { key: "columns", list: true, one: "column", many: "columns" },
  { key: "settings", list: false, many: "settings" }
];

MP.BACKUP_CHECKS = (function () {
  const missing = function (value) { return value === undefined || value === null; };
  const text = function (value) { return missing(value) || typeof value === "string"; };
  const number = function (value) { return missing(value) || Number.isFinite(value); };
  const flag = function (value) { return missing(value) || typeof value === "boolean"; };

  return {
    tasks: function (task) {
      return MP.isRecord(task) &&
        Number.isFinite(task.id) &&
        [task.title, task.notes, task.dueDate, task.status, task.cancelReason].every(text) &&
        [task.cyclesUsed, task.createdAt, task.completedAt, task.cancelledAt].every(number) &&
        flag(task.expanded) &&
        (missing(task.subtasks) || (Array.isArray(task.subtasks) && task.subtasks.every(function (subtask) {
          return MP.isRecord(subtask) && text(subtask.text) && flag(subtask.done);
        })));
    },
    sessions: function (session) {
      return MP.isRecord(session) &&
        Number.isFinite(session.startedAt) &&
        Number.isFinite(session.seconds) &&
        [session.taskId, session.endedAt, session.pauses].every(number) &&
        [session.taskTitle, session.endedBy].every(text) &&
        flag(session.completed);
    },
    columns: function (column) {
      return MP.isRecord(column) && typeof column.id === "string" && text(column.name);
    },
    settings: function (settings) {
      return Object.keys(settings).every(function (key) {
        const value = settings[key];
        if (missing(value)) return true;
        if (MP.SETTING_LIMITS[key]) return Number.isFinite(value);
        if (MP.SETTING_CHOICES[key]) return MP.SETTING_CHOICES[key].indexOf(value) !== -1;
        if (typeof MP.defaultSettings()[key] === "boolean") return typeof value === "boolean";
        return true;
      });
    }
  };
})();

/* Returns { ok: true, data, summary } or { ok: false, error }, where `error`
   is a sentence meant to be shown as it is. */
MP.readBackup = function (text) {
  let parsed;

  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { ok: false, error: "that file is not valid JSON." };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || parsed.app !== "madpomo") {
    return { ok: false, error: "that file is not a madpomo backup." };
  }

  if (typeof parsed.version === "number" && parsed.version > MP.BACKUP_VERSION) {
    return { ok: false, error: "that backup was written by a newer version of madpomo than this one." };
  }

  const data = {};
  const summary = [];
  let damaged = null;

  MP.BACKUP_PARTS.forEach(function (part) {
    const value = parsed[part.key];
    if (value === undefined || value === null) return;

    /* A missing key is fine — an older file, or one exported before that key
       existed, restores the parts it does have. */
    const check = MP.BACKUP_CHECKS[part.key];
    const good = part.list
      ? Array.isArray(value) && value.every(check)
      : MP.isRecord(value) && check(value);

    if (!good) {
      damaged = damaged || part.many;
      return;
    }

    data[part.key] = value;
    summary.push(
      part.list ? value.length + " " + (value.length === 1 ? part.one : part.many) : part.many
    );
  });

  if (damaged) {
    return { ok: false, error: "the " + damaged + " in that backup are damaged. nothing was imported." };
  }

  if (Object.keys(data).length === 0) {
    return { ok: false, error: "that backup has no madpomo data in it." };
  }

  return { ok: true, data: data, summary: summary.join(", ") };
};

/* Replaces what is stored with what the file holds, or changes nothing and
   returns false: if one part does not fit, the parts already written are put
   back. The timer is cleared
   rather than left alone: a backup has no clock in it, and a clock carried
   over from different data would be counting against a task that is not on
   this board any more. The caller reloads the page straight after. */
MP.applyBackup = function (data) {
  const before = {};

  try {
    Object.keys(data).forEach(function (key) {
      const old = localStorage.getItem(MP.KEYS[key]);
      localStorage.setItem(MP.KEYS[key], JSON.stringify(data[key]));
      before[key] = old;   // only what was really replaced
    });
    localStorage.removeItem(MP.KEYS.timer);
  } catch (error) {
    console.warn("madpomo: could not import the backup.", error);

    /* Everything out first, so the old values have their room back. */
    Object.keys(before).forEach(function (key) { localStorage.removeItem(MP.KEYS[key]); });
    Object.keys(before).forEach(function (key) {
      if (before[key] !== null) localStorage.setItem(MP.KEYS[key], before[key]);
    });
    return false;
  }

  MP.unsaved = {};
  MP.frozen = true;
  return true;
};

/* Writes the backup file and hands it to the browser as a download. Works from
   memory, so it still has everything when the storage is what broke. */
MP.exportData = function () {
  const payload = {
    app: "madpomo",
    version: MP.BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    settings: MP.settings,
    columns: MP.columns,
    tasks: MP.tasks,
    sessions: MP.loadSessions()
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const today = new Date();
  const stamp = today.getFullYear() + "-" + MP.pad2(today.getMonth() + 1) + "-" + MP.pad2(today.getDate());

  const link = document.createElement("a");
  link.href = url;
  link.download = "madpomo-" + stamp + ".json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
