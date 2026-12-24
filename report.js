/* ==========================================================================
   madpomo — the report (report.html only)

   Everything here is derived from madpomo.sessions, which the timer writes
   one row to per focus session. Nothing on this page is hardcoded: with no
   sessions logged yet it draws empty states rather than fake numbers.
   ========================================================================== */

(function () {
  const rangeSwitch = document.getElementById("range-switch");
  const kpis = document.getElementById("kpis");
  const tableRows = document.getElementById("task-table-rows");
  const insightBody = document.getElementById("insight-body");
  const pauseRows = document.getElementById("pause-rows");
  const trend = document.getElementById("trend");

  if (!rangeSwitch || !kpis || !tableRows || !pauseRows || !trend) return;

  let rangeKey = "7D";

  function esc(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function pct(value) {
    return Math.round(value) + "%";
  }

  /* A percentage of nothing is not 0%: that would read as a failure. */
  function share(summary) {
    return summary.judged === 0 ? "--" : pct(summary.followThrough);
  }

  /* Early finishes are not in the follow-through percentage, so the tile has
     to say so, or the fraction under it looks like it lost some pomodoros. */
  function followNote(summary) {
    if (summary.total === 0) return "no pomodoros in this range yet.";
    if (summary.judged === 0) return summary.early + " finished early";
    return summary.completed + " of " + summary.judged + " ran the full length" +
      (summary.early === 0 ? "" : ", " + summary.early + " finished early");
  }

  function rangeWord() {
    if (rangeKey === "30D") return "the 30 days before";
    if (rangeKey === "ALL") return "all time";
    return "the 7 days before";
  }

  /* --------------------------------------------------------------------------
     KPIs
     -------------------------------------------------------------------------- */

  function deltaNote(current, previous, decimals) {
    if (rangeKey === "ALL") return "all time";
    if (previous === 0) return "no earlier data";

    const delta = current - previous;
    const shown = Math.abs(delta).toFixed(decimals);
    if (Number(shown) === 0) return "flat vs " + rangeWord();

    return (delta > 0 ? "+" : "-") + shown + " vs " + rangeWord();
  }

  function renderKpis(summary, previous) {
    kpis.innerHTML = `
      <div class="kpi">
        <p class="kpi__label">avg pomodoros / task</p>
        <p class="kpi__value">${summary.avgPerTask.toFixed(1)}</p>
        <p class="kpi__note">${deltaNote(summary.avgPerTask, previous.avgPerTask, 1)}</p>
      </div>
      <div class="kpi">
        <p class="kpi__label">follow-through</p>
        <p class="kpi__value kpi__value--accent">${share(summary)}</p>
        <p class="kpi__note">${followNote(summary)}</p>
      </div>
      <div class="kpi">
        <p class="kpi__label">pauses / pomodoro</p>
        <p class="kpi__value">${summary.pausesPerPomodoro.toFixed(1)}</p>
        <p class="kpi__note">${summary.pauses} pause${summary.pauses === 1 ? "" : "s"} in total</p>
      </div>
      <div class="kpi">
        <p class="kpi__label">focus time</p>
        <p class="kpi__value">${MP.formatDuration(summary.seconds)}</p>
        <p class="kpi__note">across ${summary.total} pomodoro${summary.total === 1 ? "" : "s"}</p>
      </div>
    `;
  }

  /* --------------------------------------------------------------------------
     Tasks x pomodoros
     -------------------------------------------------------------------------- */

  const MAX_DOTS = 12;

  function dotClass(session) {
    const outcome = MP.sessionOutcome(session);
    if (outcome === "abandoned") return "dot dot--available";
    if (outcome === "early") return "dot dot--early";
    if ((session.pauses || 0) > 0) return "dot dot--paused";
    return "dot";
  }

  function dotsHTML(sessions) {
    const shown = sessions.slice(0, MAX_DOTS);
    const hidden = sessions.length - shown.length;

    const marks = shown.map(function (session) {
      return `<span class="${dotClass(session)}"></span>`;
    }).join("");

    const more = hidden > 0 ? `<span class="dots__more">+${hidden}</span>` : "";
    return `<div class="dots" role="cell" aria-label="${sessions.length}">${marks}${more}</div>`;
  }

  function renderTaskTable(sessions) {
    const groups = MP.byTask(sessions);

    if (groups.length === 0) {
      tableRows.innerHTML = `<p class="empty">no pomodoros in this range yet.</p>`;
      return;
    }

    tableRows.innerHTML = groups.map(function (group, index) {
      const isLast = index === groups.length - 1;
      const full = group.followThrough >= 100;

      return `
        <div class="task-table__row${isLast ? " task-table__row--last" : ""}" role="row">
          <p class="task-table__name" role="cell"${group.key === "none" ? "" : " data-no-i18n"}>${esc(group.title)}</p>
          ${dotsHTML(group.sessions)}
          <p class="task-table__num task-table__num--bold" role="cell">${group.judged === 0 ? "--" : group.completed + "/" + group.judged}</p>
          <p class="task-table__num" role="cell">${group.pauses}</p>
          <div class="bar" role="cell">
            <div class="bar__track">
              <div class="bar__value${full ? " bar__value--accent" : ""}" style="width: ${Math.round(group.followThrough)}%"></div>
            </div>
            <p class="bar__label">${share(group)}</p>
          </div>
        </div>
      `;
    }).join("");
  }

  /* --------------------------------------------------------------------------
     Insight — written from the numbers, not stored
     -------------------------------------------------------------------------- */

  function renderInsight(sessions, summary, previous) {
    if (!insightBody) return;

    if (summary.total === 0) {
      insightBody.textContent = "No pomodoros logged in this range yet. Press start on the board and this page fills itself in.";
      return;
    }

    const parts = [];

    /* With nothing but early finishes there is no percentage to report,
       because none of those sessions says anything about riding one out. */
    if (summary.judged === 0) {
      insightBody.textContent = "Every pomodoro in this range ended because you finished the task.";
      return;
    }

    parts.push("You reach 00:00 on " + pct(summary.followThrough) + " of your pomodoros.");

    /* "That is ..." has to follow the percentage it refers to, so nothing goes
       between these two. */
    if (rangeKey !== "ALL" && previous.judged > 0) {
      const change = summary.followThrough - previous.followThrough;
      if (Math.abs(change) < 1) {
        parts.push("That is flat against " + rangeWord() + ".");
      } else {
        parts.push("That is " + pct(Math.abs(change)) + (change > 0 ? " up from " : " down from ") + rangeWord() + ".");
      }
    }

    if (summary.early > 0) {
      parts.push("Pomodoros you ended by finishing the task are not in that percentage.");
    }

    const groups = MP.byTask(sessions);
    const worst = groups.filter(function (group) {
      return group.judged >= 2 && group.followThrough < 100;
    }).sort(function (a, b) {
      return a.followThrough - b.followThrough;
    })[0];

    if (worst) {
      parts.push('Most abandoned pomodoros sit in "' + worst.title + '". Try splitting it into smaller tasks.');
    }

    insightBody.textContent = parts.join(" ");
  }

  /* --------------------------------------------------------------------------
     Pauses per pomodoro
     -------------------------------------------------------------------------- */

  function renderPauses(sessions) {
    const buckets = MP.pauseHistogram(sessions);
    const total = sessions.length;

    const rows = [
      { label: "no pause", count: buckets.none, accent: true },
      { label: "1 pause", count: buckets.one, accent: false },
      { label: "2+ pauses", count: buckets.many, accent: false }
    ];

    pauseRows.innerHTML = rows.map(function (row) {
      const width = total === 0 ? 0 : Math.round((row.count / total) * 100);

      return `
        <div class="pause-row">
          <div class="pause-row__labels">
            <p>${row.label}</p>
            <p class="pause-row__count">${row.count}</p>
          </div>
          <div class="pause-bar">
            <div class="pause-bar__value${row.accent ? " pause-bar__value--accent" : ""}" style="width: ${width}%"></div>
            <div class="pause-bar__track"></div>
          </div>
        </div>
      `;
    }).join("");
  }

  /* --------------------------------------------------------------------------
     Follow-through, last 4 weeks (always weeks, whatever the range switch says)
     -------------------------------------------------------------------------- */

  function renderTrend(allSessions) {
    const weeks = MP.weeklyTrend(allSessions, 4);

    trend.innerHTML = weeks.map(function (week, index) {
      const isCurrent = index === weeks.length - 1;
      const height = week.judged === 0 ? 0 : Math.round(week.pct);

      return `
        <div class="trend__col">
          <div class="trend__zone">
            <div class="trend__bar${isCurrent ? " trend__bar--accent" : ""}" style="height: ${height}%"></div>
          </div>
          <p class="trend__value">${week.judged === 0 ? "--" : pct(week.pct)}</p>
          <p class="trend__label">${week.label}</p>
        </div>
      `;
    }).join("");
  }

  /* --------------------------------------------------------------------------
     Wiring
     -------------------------------------------------------------------------- */

  function render() {
    const all = MP.loadSessions();
    const range = MP.rangeFor(rangeKey);
    const sessions = MP.inRange(all, range);
    const summary = MP.summarize(sessions);
    const previous = MP.summarize(MP.inRange(all, MP.previousRange(range)));

    renderKpis(summary, previous);
    renderTaskTable(sessions);
    renderInsight(sessions, summary, previous);
    renderPauses(sessions);
    renderTrend(all);
  }

  rangeSwitch.addEventListener("click", function (event) {
    const button = event.target.closest(".segmented__item");
    if (!button) return;

    rangeKey = button.dataset.range;

    rangeSwitch.querySelectorAll(".segmented__item").forEach(function (item) {
      item.classList.toggle("segmented__item--active", item === button);
      item.setAttribute("aria-pressed", item === button ? "true" : "false");
    });

    render();
  });

  MP.onDataChanged(render);
  render();
})();
