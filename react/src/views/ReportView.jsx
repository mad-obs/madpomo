import { useState } from "react";
import { useMadpomo } from "../store.jsx";
import {
  byTask,
  formatDuration,
  inRange,
  pauseHistogram,
  previousRange,
  rangeFor,
  sessionOutcome,
  summarize,
  weeklyTrend
} from "../lib/stats.js";

const MAX_DOTS = 12;
const RANGES = ["7D", "30D", "ALL"];

const pct = (value) => Math.round(value) + "%";

/* A percentage of nothing is not 0%: that would read as a failure. */
const share = (summary) => (summary.judged === 0 ? "--" : pct(summary.followThrough));

function dotClass(session) {
  const outcome = sessionOutcome(session);
  if (outcome === "abandoned") return "dot dot--available";
  if (outcome === "early") return "dot dot--early";
  return (session.pauses || 0) > 0 ? "dot dot--paused" : "dot";
}

/* Early finishes are not in the follow-through percentage, so the tile has to
   say so, or the fraction under it looks like it lost some pomodoros. */
function followNote(summary) {
  if (summary.total === 0) return "no pomodoros in this range yet.";
  if (summary.judged === 0) return summary.early + " finished early";
  return (
    summary.completed + " of " + summary.judged + " ran the full length" +
    (summary.early === 0 ? "" : ", " + summary.early + " finished early")
  );
}

export default function ReportView() {
  const { sessions, settings } = useMadpomo();
  const [rangeKey, setRangeKey] = useState("7D");

  const range = rangeFor(rangeKey);
  const inView = inRange(sessions, range);
  const summary = summarize(inView);
  const previous = summarize(inRange(sessions, previousRange(range)));
  const groups = byTask(inView);
  const buckets = pauseHistogram(inView);
  const weeks = weeklyTrend(sessions, settings, 4);

  const rangeWord = rangeKey === "30D" ? "the 30 days before" : rangeKey === "ALL" ? "all time" : "the 7 days before";

  function deltaNote(current, before, decimals) {
    if (rangeKey === "ALL") return "all time";
    if (before === 0) return "no earlier data";
    const delta = current - before;
    const shown = Math.abs(delta).toFixed(decimals);
    if (Number(shown) === 0) return "flat vs " + rangeWord;
    return (delta > 0 ? "+" : "-") + shown + " vs " + rangeWord;
  }

  function insight() {
    if (summary.total === 0) {
      return "No pomodoros logged in this range yet. Press start on the board and this page fills itself in.";
    }

    /* With nothing but early finishes there is no percentage to report,
       because none of those sessions says anything about riding one out. */
    if (summary.judged === 0) {
      return "Every pomodoro in this range ended because you finished the task.";
    }

    const parts = ["You reach 00:00 on " + pct(summary.followThrough) + " of your pomodoros."];

    /* "That is ..." has to follow the percentage it refers to, so nothing goes
       between these two. */
    if (rangeKey !== "ALL" && previous.judged > 0) {
      const change = summary.followThrough - previous.followThrough;
      if (Math.abs(change) < 1) parts.push("That is flat against " + rangeWord + ".");
      else parts.push("That is " + pct(Math.abs(change)) + (change > 0 ? " up from " : " down from ") + rangeWord + ".");
    }

    if (summary.early > 0) {
      parts.push("Pomodoros you ended by finishing the task are not in that percentage.");
    }

    const worst = groups
      .filter((group) => group.judged >= 2 && group.followThrough < 100)
      .sort((a, b) => a.followThrough - b.followThrough)[0];

    if (worst) parts.push('Most abandoned pomodoros sit in "' + worst.title + '". Try splitting it into smaller tasks.');

    return parts.join(" ");
  }

  return (
    <>
      <section className="toolbar">
        <h1 className="toolbar__title">Pomodoro Report</h1>
        <div className="segmented">
          {RANGES.map((key) => (
            <button
              key={key}
              type="button"
              className={"segmented__item" + (key === rangeKey ? " segmented__item--active" : "")}
              aria-pressed={key === rangeKey}
              onClick={() => setRangeKey(key)}
            >
              {key}
            </button>
          ))}
        </div>
      </section>

      <div className="content">
        <div className="insight">
          <div className="insight__text">
            <p className="insight__label">//Insight</p>
            <p className="insight__body">{insight()}</p>
          </div>
        </div>

        <section className="kpis">
          <div className="kpi">
            <p className="kpi__label">avg pomodoros / task</p>
            <p className="kpi__value">{summary.avgPerTask.toFixed(1)}</p>
            <p className="kpi__note">{deltaNote(summary.avgPerTask, previous.avgPerTask, 1)}</p>
          </div>
          <div className="kpi">
            <p className="kpi__label">follow-through</p>
            <p className="kpi__value kpi__value--accent">{share(summary)}</p>
            <p className="kpi__note">{followNote(summary)}</p>
          </div>
          <div className="kpi">
            <p className="kpi__label">pauses / pomodoro</p>
            <p className="kpi__value">{summary.pausesPerPomodoro.toFixed(1)}</p>
            <p className="kpi__note">{`${summary.pauses} pause${summary.pauses === 1 ? "" : "s"} in total`}</p>
          </div>
          <div className="kpi">
            <p className="kpi__label">focus time</p>
            <p className="kpi__value">{formatDuration(summary.seconds)}</p>
            <p className="kpi__note">{`across ${summary.total} pomodoro${summary.total === 1 ? "" : "s"}`}</p>
          </div>
        </section>

        <section className="report-grid">
          <div className="report-grid__left">
            <div className="card">
              <h2 className="card__title" id="task-table-title">//Tasks x Pomodoros</h2>
              <div className="task-table" role="table" aria-labelledby="task-table-title">
                <div className="task-table__head" role="row">
                  <p className="task-table__col--name" role="columnheader">task</p>
                  <p className="task-table__col--dots" role="columnheader">pomodoros</p>
                  <p className="task-table__col--num" role="columnheader">done</p>
                  <p className="task-table__col--num" role="columnheader">pauses</p>
                  <p className="task-table__col--bar" role="columnheader">follow-through</p>
                </div>

                <div className="task-table__rows" role="rowgroup">
                  {groups.length === 0 ? (
                    <p className="empty">no pomodoros in this range yet.</p>
                  ) : (
                    groups.map((group, index) => (
                      <div
                        key={group.key}
                        role="row"
                        className={"task-table__row" + (index === groups.length - 1 ? " task-table__row--last" : "")}
                      >
                        <p className="task-table__name" role="cell" data-no-i18n={group.key === "none" ? undefined : ""}>{group.title}</p>
                        <div className="dots" role="cell" aria-label={String(group.total)}>
                          {group.sessions.slice(0, MAX_DOTS).map((session, i) => (
                            <span key={i} className={dotClass(session)} />
                          ))}
                          {group.total > MAX_DOTS ? (
                            <span className="dots__more">+{group.total - MAX_DOTS}</span>
                          ) : null}
                        </div>
                        <p className="task-table__num task-table__num--bold" role="cell">{group.judged === 0 ? "--" : group.completed + "/" + group.judged}</p>
                        <p className="task-table__num" role="cell">{group.pauses}</p>
                        <div className="bar" role="cell">
                          <div className="bar__track">
                            <div
                              className={"bar__value" + (group.followThrough >= 100 ? " bar__value--accent" : "")}
                              style={{ width: Math.round(group.followThrough) + "%" }}
                            />
                          </div>
                          <p className="bar__label">{share(group)}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="dots-legend">
                  <div className="dots-legend__item"><span className="dot" /><p>completed</p></div>
                  <div className="dots-legend__item"><span className="dot dot--paused" /><p>completed after a pause</p></div>
                  <div className="dots-legend__item"><span className="dot dot--early" /><p>task finished early</p></div>
                  <div className="dots-legend__item"><span className="dot dot--available" /><p>not followed through</p></div>
                </div>
              </div>
            </div>
          </div>

          <div className="report-grid__right">
            <div className="card">
              <h2 className="card__title">//Pauses per Pomodoro</h2>
              <div className="pause-rows">
                {[
                  { label: "no pause", count: buckets.none, accent: true },
                  { label: "1 pause", count: buckets.one, accent: false },
                  { label: "2+ pauses", count: buckets.many, accent: false }
                ].map((row) => (
                  <div className="pause-row" key={row.label}>
                    <div className="pause-row__labels">
                      <p>{row.label}</p>
                      <p className="pause-row__count">{row.count}</p>
                    </div>
                    <div className="pause-bar">
                      <div
                        className={"pause-bar__value" + (row.accent ? " pause-bar__value--accent" : "")}
                        style={{ width: (summary.total === 0 ? 0 : Math.round((row.count / summary.total) * 100)) + "%" }}
                      />
                      <div className="pause-bar__track" />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="card">
              <h2 className="card__title">//Follow-through, Last 4 Weeks</h2>
              <div className="trend">
                {weeks.map((week, index) => (
                  <div className="trend__col" key={week.label}>
                    <div className="trend__zone">
                      <div
                        className={"trend__bar" + (index === weeks.length - 1 ? " trend__bar--accent" : "")}
                        style={{ height: (week.judged === 0 ? 0 : Math.round(week.pct)) + "%" }}
                      />
                    </div>
                    <p className="trend__value">{week.judged === 0 ? "--" : pct(week.pct)}</p>
                    <p className="trend__label">{week.label}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
