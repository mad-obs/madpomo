/* ==========================================================================
   madpomo (React) — dates and statistics

   Pure functions, no React. Same formulas as the plain-JS build; the only
   change is that the two settings-dependent ones (week start, time format)
   take settings as an argument instead of reading a global.
   ========================================================================== */

export const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEKDAYS_LONG = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
export const WEEKDAYS_SHORT = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const MONTHS_SHORT = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

export const pad2 = (value) => String(value).padStart(2, "0");

/* --------------------------------------------------------------------------
   Dates
   -------------------------------------------------------------------------- */

export function startOfDay(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function startOfWeek(date, settings) {
  const firstDay = settings.weekStartsOn === "SUN" ? 0 : 1;
  const start = startOfDay(date);
  start.setDate(start.getDate() - ((start.getDay() - firstDay + 7) % 7));
  return start;
}

export function startOfMonth(date) {
  const start = startOfDay(date);
  start.setDate(1);
  return start;
}

/* "13/10/2026" */
export function formatDate(date) {
  return pad2(date.getDate()) + "/" + MONTHS_SHORT[date.getMonth()] + "/" + date.getFullYear();
}

/* "12:24" or "12:24:07", "4:24 pm" in 12H mode */
export function formatTime(date, settings, withSeconds) {
  const clock =
    settings.timeFormat === "12H"
      ? date.getHours() % 12 === 0
        ? 12
        : date.getHours() % 12
      : pad2(date.getHours());

  let text = clock + ":" + pad2(date.getMinutes());
  if (withSeconds) text = text + ":" + pad2(date.getSeconds());
  if (settings.timeFormat === "12H") text = text + (date.getHours() < 12 ? " am" : " pm");
  return text;
}

/* "monday . 13/10/2026 . 12:24:07" */
export function formatHeaderDate(date, settings) {
  return WEEKDAYS_LONG[date.getDay()] + " . " + formatDate(date) + " . " + formatTime(date, settings, true);
}

/* "10h 50m", "50m", "0m" */
export function formatDuration(seconds) {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return hours === 0 ? minutes + "m" : hours + "h " + minutes + "m";
}

/* "25:00" */
export function formatClock(seconds) {
  const safe = Math.max(0, seconds);
  return pad2(Math.floor(safe / 60)) + ":" + pad2(safe % 60);
}

/* The phase heading over the clock: "//focus | #2 of 4", "//break" or
   "//long break". Lives here rather than in the sidebar because the mobile
   timer bar shows the same thing, and two copies of it would eventually
   disagree about what a long break is called. */
export function phaseLabel(timer, settings) {
  if (timer.phase === "focus") {
    return "//focus | #" + timer.cycle + " of " + settings.cycleLength;
  }
  return timer.cycle >= settings.cycleLength ? "//long break" : "//break";
}

/* What the one primary timer button says. It starts and pauses whatever phase
   the clock is in. A waiting break says so, because "start" alone read as the
   next pomodoro, and a paused clock says it goes on from where it stopped.
   `full` is the length of the phase: a break has no log entry to tell a paused
   one from one that has not started. */
export function startLabel(timer, full) {
  if (timer.isRunning) return "pause";

  /* In the three seconds at 00:00 the button already acts on the next phase. */
  if (timer.timeLeft <= 0) return timer.phase === "focus" ? "start break" : "start";

  if (timer.phase === "break") return timer.timeLeft === full ? "start break" : "resume";
  return timer.sessionStartedAt === null ? "start" : "resume";
}

/* What the clock is doing with the task it is on, for the line over the card's
   title. Null when it is doing nothing: a clock that was reset, or a pomodoro
   that waits to be started. */
export function taskState(timer) {
  if (timer.phase === "break") return timer.timeLeft > 0 ? "break" : null;
  if (timer.isRunning) return "focus";
  if (timer.timeLeft <= 0) return "break";
  return timer.sessionStartedAt === null ? null : "paused";
}

export const TASK_STATE_LABELS = { focus: "//in focus", paused: "//paused", break: "//break" };

/* The due date of a closed card, or null when there is nothing to show: no
   date, a date that is free text from an old save, or a task that is over.
   The time is only there on the day itself, when it decides whether the task
   is late, and the year only when it is another one. */
export function deadline(task, settings, now) {
  if (!task.dueDate || task.status === "completed" || task.status === "cancelled") return null;
  const due = new Date(task.dueDate);
  if (Number.isNaN(due.getTime())) return null;

  const today = new Date(now);
  let text = pad2(due.getDate()) + "/" + MONTHS_SHORT[due.getMonth()];
  if (due.getFullYear() !== today.getFullYear()) text = text + "/" + due.getFullYear();
  if (due.toDateString() === today.toDateString()) text = text + " | " + formatTime(due, settings);

  const late = due.getTime() < now;
  return { late, text: (late ? "late: " : "due: ") + text };
}

/* --------------------------------------------------------------------------
   Ranges
   -------------------------------------------------------------------------- */

export function rangeFor(key, now = Date.now()) {
  if (key === "ALL") return { from: 0, to: now };

  const days = key === "30D" ? 30 : 7;
  const start = startOfDay(new Date(now));
  start.setDate(start.getDate() - (days - 1));
  return { from: start.getTime(), to: now };
}

export function previousRange(range) {
  const span = range.to - range.from;
  return { from: range.from - span, to: range.from };
}

export function inRange(sessions, range) {
  return sessions.filter((s) => s.startedAt >= range.from && s.startedAt <= range.to);
}

/* --------------------------------------------------------------------------
   Aggregations
   -------------------------------------------------------------------------- */

/* What a logged session counts as. There are three outcomes, and the old
   boolean could hold two. "completed" ran the full length. "early" ended
   because the task was finished, so it is kept out of the follow-through
   percentage rather than counted on either side of it. "abandoned" is a break
   taken early, a reset, or a task cancelled.

   Rows logged before the timer recorded a reason only have `completed`, so
   they fall back to the old reading rather than being guessed at. */
export function sessionOutcome(session) {
  if (!session.endedBy) return session.completed ? "completed" : "abandoned";
  if (session.endedBy === "clock") return "completed";
  if (session.endedBy === "task-finished") return "early";
  return "abandoned";
}

export function summarize(sessions) {
  let completed = 0;
  let pauses = 0;
  let seconds = 0;
  const taskKeys = {};

  let early = 0;

  sessions.forEach((session) => {
    const outcome = sessionOutcome(session);
    if (outcome === "completed") completed += 1;
    if (outcome === "early") early += 1;
    pauses += session.pauses || 0;
    seconds += session.seconds || 0;
    taskKeys[session.taskId === null ? "none" : session.taskId] = true;
  });

  const total = sessions.length;
  const taskCount = Object.keys(taskKeys).length;

  /* Follow-through measures whether a pomodoro you start gets ridden out. A
     session you ended because the work was done is no evidence either way, so
     it stays out of the denominator. Counting it as a failure punished
     finishing early; counting it as a success would let four six-minute tasks
     read as four full pomodoros. */
  const judged = total - early;

  return {
    total,
    completed,
    early,
    judged,
    abandoned: judged - completed,
    pauses,
    seconds,
    taskCount,
    followThrough: judged === 0 ? 0 : (completed / judged) * 100,
    pausesPerPomodoro: total === 0 ? 0 : pauses / total,
    // work done on a task, so an early finish belongs here
    avgPerTask: taskCount === 0 ? 0 : (completed + early) / taskCount
  };
}

/* One row per task that has sessions, busiest first. */
export function byTask(sessions) {
  const groups = [];
  const index = {};

  sessions.forEach((session) => {
    const key = session.taskId === null ? "none" : String(session.taskId);

    if (index[key] === undefined) {
      index[key] = groups.length;
      groups.push({ key, title: session.taskTitle || "no task", sessions: [], completed: 0, early: 0, pauses: 0 });
    }

    const group = groups[index[key]];
    group.title = session.taskTitle || group.title;
    group.sessions.push(session);
    const outcome = sessionOutcome(session);
    if (outcome === "completed") group.completed += 1;
    if (outcome === "early") group.early += 1;
    group.pauses += session.pauses || 0;
  });

  groups.forEach((group) => {
    group.total = group.sessions.length;
    // same rule as the summary: an early finish is not judged either way
    group.judged = group.total - group.early;
    group.abandoned = group.judged - group.completed;
    group.followThrough = group.judged === 0 ? 0 : (group.completed / group.judged) * 100;
  });

  return groups.sort((a, b) => b.total - a.total);
}

export function pauseHistogram(sessions) {
  const buckets = { none: 0, one: 0, many: 0 };

  sessions.forEach((session) => {
    const pauses = session.pauses || 0;
    if (pauses === 0) buckets.none += 1;
    else if (pauses === 1) buckets.one += 1;
    else buckets.many += 1;
  });

  return buckets;
}

/* Follow-through per week, oldest first, ending with the current week. */
export function weeklyTrend(sessions, settings, weeks = 4) {
  const thisWeekStart = startOfWeek(new Date(), settings);
  const rows = [];

  for (let back = weeks - 1; back >= 0; back -= 1) {
    // by date and not by milliseconds: a clock change would land on the day before
    const start = new Date(thisWeekStart);
    start.setDate(start.getDate() - back * 7);
    const from = start.getTime();
    const summary = summarize(inRange(sessions, { from, to: from + 7 * DAY_MS }));

    rows.push({
      label: back === 0 ? "this week" : pad2(start.getDate()) + "/" + MONTHS_SHORT[start.getMonth()],
      pct: summary.followThrough,
      judged: summary.judged
    });
  }

  return rows;
}

/* Completed pomodoros per day, oldest first, ending today. */
export function pomodorosPerDay(sessions, days = 7) {
  const today = startOfDay(new Date());
  const rows = [];

  for (let back = days - 1; back >= 0; back -= 1) {
    const dayStart = new Date(today.getTime());
    dayStart.setDate(dayStart.getDate() - back);
    const dayEnd = dayStart.getTime() + DAY_MS;

    const finished = sessions.filter(
      (s) => s.completed && s.startedAt >= dayStart.getTime() && s.startedAt < dayEnd
    );

    rows.push({ label: WEEKDAYS_SHORT[dayStart.getDay()], count: finished.length, isToday: back === 0 });
  }

  return rows;
}

/* Counts for the sidebar //task overview. */
export function taskOverview(tasks, settings) {
  const now = new Date();
  const dayStart = startOfDay(now).getTime();
  const weekStart = startOfWeek(now, settings).getTime();
  const monthStart = startOfMonth(now).getTime();

  let today = 0;
  let week = 0;
  let month = 0;
  let cancelled = 0;

  tasks.forEach((task) => {
    if (task.status === "cancelled") cancelled += 1;
    if (task.status !== "completed" || !task.completedAt) return;
    if (task.completedAt >= dayStart) today += 1;
    if (task.completedAt >= weekStart) week += 1;
    if (task.completedAt >= monthStart) month += 1;
  });

  return { today, week, month, cancelled };
}
