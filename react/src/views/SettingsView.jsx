import { useEffect, useRef, useState } from "react";
import { useMadpomo } from "../store.jsx";
import { navigate } from "../hooks/useHashRoute.js";
import { translate } from "../lib/i18n.js";
import { askToNotify, BLOCKED_TEXT, canNotify } from "../lib/notify.js";
import { WINDOWS_APP } from "../lib/platform.js";
import { WINDOWS_TEXT } from "../lib/windowsText.js";
import * as db from "../lib/storage.js";

const STEPPERS = [
  { key: "focusMinutes", label: "focus length", hint: "Minutes per pomodoro", min: 1, max: 90 },
  { key: "shortBreakMinutes", label: "short break", hint: "Minutes between pomodoros", min: 1, max: 30 },
  { key: "longBreakMinutes", label: "long break", hint: "Minutes after a full cycle", min: 1, max: 60 },
  { key: "cycleLength", label: "cycle length", hint: "Pomodoros before a long break", min: 2, max: 8 }
];

/* The number between - and +. It can be typed, because from 25 to 50 is a lot
   of clicks. Kept as text until it is done, so the clock does not follow every
   digit on the way there. */
function StepperValue({ item, value, onChange }) {
  const [draft, setDraft] = useState(null);

  function commit() {
    const typed = parseInt(draft, 10);
    if (Number.isFinite(typed)) onChange(typed);
    setDraft(null);
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      className="stepper__value"
      aria-label={item.label}
      value={draft === null ? value : draft}
      // the whole number is selected, so typing replaces it
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value.replace(/\D/g, "").slice(0, 3))}
      onBlur={() => {
        if (draft !== null) commit();
      }}
      onKeyDown={(event) => {
        if (!["Enter", "Escape", "ArrowUp", "ArrowDown"].includes(event.key)) return;
        const field = event.target;
        requestAnimationFrame(() => field.select());

        if (event.key === "Enter" && draft !== null) commit();
        if (event.key === "Escape") setDraft(null);
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          setDraft(null);
          onChange(value + (event.key === "ArrowUp" ? 1 : -1));
        }
      }}
    />
  );
}

export default function SettingsView({ params }) {
  const { settings, setSettings, exportData } = useMadpomo();
  const [legal, setLegal] = useState(params ? params.get("legal") : null);
  const [resetting, setResetting] = useState(false);
  const [promptReset, setPromptReset] = useState(false);

  /* The file picked for import, held between choosing it and confirming the
     replacement; `importError` is the sentence shown in place of the hint. */
  const [pendingBackup, setPendingBackup] = useState(null);
  const [importError, setImportError] = useState("");

  const legalDialog = useRef(null);
  const resetDialog = useRef(null);
  const importDialog = useRef(null);
  const importInput = useRef(null);

  useEffect(() => {
    const dialog = legalDialog.current;
    if (!dialog) return;
    if (legal && !dialog.open) dialog.showModal();
    if (!legal && dialog.open) dialog.close();
  }, [legal]);

  useEffect(() => {
    const dialog = resetDialog.current;
    if (!dialog) return;
    if (resetting && !dialog.open) dialog.showModal();
    if (!resetting && dialog.open) dialog.close();
  }, [resetting]);

  useEffect(() => {
    const dialog = importDialog.current;
    if (!dialog) return;
    if (pendingBackup && !dialog.open) dialog.showModal();
    if (!pendingBackup && dialog.open) dialog.close();
  }, [pendingBackup]);

  function setNumber(item, value) {
    const next = Math.min(item.max, Math.max(item.min, value));
    setSettings((current) => ({ ...current, [item.key]: next }));
  }

  function toggle(key, checked) {
    if (key === "desktopNotifications" && checked && canNotify()) {
      if (Notification.permission === "denied") {
        window.alert(translate(BLOCKED_TEXT));
        return;
      }
      askToNotify().then((answer) => {
        if (answer !== "granted") setSettings((current) => ({ ...current, [key]: false }));
      });
    }

    setSettings((current) => ({ ...current, [key]: checked }));
  }

  /* Import — the other half of export. An export nothing can read back is
     not a backup, so this is what makes the file worth keeping. */
  async function chooseBackup(event) {
    const file = event.target.files && event.target.files[0];

    /* Cleared either way: without this, picking the same file a second time
       is not a change and the event never fires again. */
    event.target.value = "";
    if (!file) return;

    let result;

    try {
      result = db.readBackup(await file.text());
    } catch (error) {
      console.warn("madpomo: could not read the chosen file.", error);
      setImportError("that file could not be read.");
      return;
    }

    if (!result.ok) {
      setImportError(result.error);
      return;
    }

    setImportError("");
    setPendingBackup(result);
  }

  function applyBackup() {
    const imported = db.applyBackup(pendingBackup.data);
    setPendingBackup(null);
    if (imported) window.location.reload();
    else setImportError("there is not enough storage for that backup. nothing was imported.");
  }

  function wipeEverything() {
    db.clearAll();
    setResetting(false);
    window.location.reload();
  }

  return (
    <>
      <section className="toolbar">
        <h1 className="toolbar__title">Settings</h1>
      </section>

      <div className="content">
        <div className="settings-grid">
          <div className="settings-grid__left">
            <div className="card">
              <h2 className="card__title">//timer</h2>
              {STEPPERS.map((item) => (
                <div className="setting" key={item.key}>
                  <div className="setting__text">
                    <p className="setting__label">{item.label}</p>
                    <p className="setting__hint">{item.hint}</p>
                  </div>
                  <div className="stepper">
                    <button
                      type="button"
                      className="stepper__btn"
                      aria-label={"decrease " + item.label}
                      disabled={settings[item.key] <= item.min}
                      onClick={() => setNumber(item, settings[item.key] - 1)}
                    >
                      -
                    </button>
                    <StepperValue item={item} value={settings[item.key]} onChange={(value) => setNumber(item, value)} />
                    <button
                      type="button"
                      className="stepper__btn"
                      aria-label={"increase " + item.label}
                      disabled={settings[item.key] >= item.max}
                      onClick={() => setNumber(item, settings[item.key] + 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
              ))}

              <div className="setting">
                <div className="setting__text">
                  <p className="setting__label">auto-start next session</p>
                  <p className="setting__hint">Start the break or focus automatically</p>
                </div>
                <input
                  type="checkbox"
                  id="auto-start-toggle"
                  className="toggle__input"
                  aria-label="auto-start next session"
                  checked={settings.autoStart}
                  onChange={(event) => toggle("autoStart", event.target.checked)}
                />
                <label htmlFor="auto-start-toggle" className="toggle"><span className="toggle__knob" /></label>
              </div>
            </div>

            <div className="card">
              <h2 className="card__title">//notifications</h2>

              <div className="setting">
                <div className="setting__text">
                  <p className="setting__label">sound when a session ends</p>
                  <p className="setting__hint">A short tone at the end of focus and breaks</p>
                </div>
                <input
                  type="checkbox"
                  id="sound-toggle"
                  className="toggle__input"
                  aria-label="sound when a session ends"
                  checked={settings.sound}
                  onChange={(event) => toggle("sound", event.target.checked)}
                />
                <label htmlFor="sound-toggle" className="toggle"><span className="toggle__knob" /></label>
              </div>

              <div className="setting">
                <div className="setting__text">
                  <p className="setting__label">desktop notifications</p>
                  <p className="setting__hint">Show an alert when the timer finishes</p>
                </div>
                <input
                  type="checkbox"
                  id="desktop-toggle"
                  className="toggle__input"
                  aria-label="desktop notifications"
                  checked={settings.desktopNotifications}
                  onChange={(event) => toggle("desktopNotifications", event.target.checked)}
                />
                <label htmlFor="desktop-toggle" className="toggle"><span className="toggle__knob" /></label>
              </div>
            </div>

            <div className="card">
              <h2 className="card__title">//general</h2>

              {[
                { key: "timeFormat", label: "time format", options: ["24H", "12H"] },
                { key: "weekStartsOn", label: "week starts on", options: ["MON", "SUN"] }
              ].map((group) => (
                <div className="setting" key={group.key}>
                  <div className="setting__text">
                    <p className="setting__label">{group.label}</p>
                  </div>
                  <div className="segmented">
                    {group.options.map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={
                          "segmented__item" + (settings[group.key] === option ? " segmented__item--active" : "")
                        }
                        aria-pressed={settings[group.key] === option}
                        onClick={() => setSettings((current) => ({ ...current, [group.key]: option }))}
                      >
                        {option}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="settings-grid__right">
            <div className="card">
              <h2 className="card__title">//help</h2>

              <div className="setting">
                <div className="setting__text">
                  <p className="setting__label">tutorial</p>
                  <p className="setting__hint">A guided tour of the board, the timer and the report</p>
                </div>
                <button type="button" className="btn btn--primary" onClick={() => navigate("board", "tour=1")}>
                  open tutorial
                </button>
              </div>

              <div className="setting">
                <div className="setting__text">
                  <p className="setting__label">welcome prompt</p>
                  <p className="setting__hint">Ask again, next time the board opens</p>
                </div>
                <button
                  type="button"
                  className="btn"
                  disabled={promptReset}
                  onClick={() => {
                    try {
                      localStorage.removeItem(db.KEYS.tutorial);
                    } catch (error) {
                      console.warn("madpomo: could not clear the tutorial flag.", error);
                    }
                    setPromptReset(true);
                  }}
                >
                  {promptReset ? "it will ask again" : "show again"}
                </button>
              </div>
            </div>

            <div className="card">
              <h2 className="card__title">//data</h2>

              <div className="setting">
                <div className="setting__text">
                  <p className="setting__label">export my data</p>
                  <p className="setting__hint">Download tasks and pomodoros as a file</p>
                </div>
                <button type="button" className="btn" onClick={exportData}>export</button>
              </div>

              <div className="setting">
                <div className="setting__text">
                  <p className="setting__label">import a backup</p>
                  <p className={"setting__hint" + (importError ? " setting__hint--error" : "")}>
                    {importError || "Restore an exported file over what is here"}
                  </p>
                </div>
                {/* The button is the real control; the input only opens the
                    file picker, so it is never reached on its own. */}
                <input
                  type="file"
                  accept="application/json,.json"
                  ref={importInput}
                  onChange={chooseBackup}
                  hidden
                />
                <button type="button" className="btn" onClick={() => {
                  setImportError("");
                  importInput.current.click();
                }}>import</button>
              </div>
            </div>

            <div className="card">
              <h2 className="card__title">//legal</h2>

              <button type="button" className="link" onClick={() => setLegal("terms")}>
                <div className="setting__text">
                  <p className="setting__label">terms of use</p>
                  <p className="setting__hint">What you agree to by using madpomo</p>
                </div>
                <span className="link__arrow">-&gt;</span>
              </button>

              <button type="button" className="link" onClick={() => setLegal("privacy")}>
                <div className="setting__text">
                  <p className="setting__label">privacy policy</p>
                  <p className="setting__hint">What is stored, and where it stays</p>
                </div>
                <span className="link__arrow">-&gt;</span>
              </button>
            </div>

            <div className="card card--danger">
              <h2 className="card__title">//danger zone</h2>
              <div className="setting setting--stack">
                <div className="setting__text">
                  <p className="setting__label">reset everything</p>
                  <p className="setting__hint">Deletes every task, pomodoro, column and setting madpomo keeps on this device. This cannot be undone.</p>
                </div>
                <button type="button" className="btn btn--outline-danger" onClick={() => setResetting(true)}>
                  reset
                </button>
              </div>
            </div>

            <p className="settings-note">Changes are saved automatically. Sound starts off each time.</p>
          </div>
        </div>
      </div>

      <dialog className="dialog dialog--doc" ref={legalDialog} onClose={() => setLegal(null)}>
        {legal === "privacy" ? (
          <>
            <h2 className="dialog__title">//privacy policy</h2>
            <h3 className="dialog__heading">What Is Collected</h3>
            <p className="dialog__text">Nothing is collected: no account, analytics, cookies or tracking. There is no server to send anything to.</p>
            <h3 className="dialog__heading">What Is Stored, and Where</h3>
            <p className="dialog__text">Your tasks, your pomodoro log, the timer state and your settings are saved in madpomo&apos;s own storage (localStorage), on this device. They are not sent or synced anywhere.</p>
            <h3 className="dialog__heading">What the App Requests</h3>
            <p className="dialog__text">
              {WINDOWS_APP ? WINDOWS_TEXT.requests : "Its own files. Nothing else is requested, and nothing about you is sent."}
            </p>
            <h3 className="dialog__heading">Deleting It</h3>
            <p className="dialog__text">
              {WINDOWS_APP ? WINDOWS_TEXT.deleting : "Reset everything under //danger zone wipes all of it at once. If you use madpomo in a browser, clearing the browser data does the same."}
            </p>
            <h3 className="dialog__heading">Checking Any of This</h3>
            <p className="dialog__text">The code is public. Anyone can read it and see what it does.</p>
          </>
        ) : (
          <>
            <h2 className="dialog__title">//terms of use</h2>
            <h3 className="dialog__heading">What This Is</h3>
            <p className="dialog__text">madpomo is a task board with a pomodoro timer built into it. It is free, it is open source, and it runs on your device. There is no account, no subscription, and no server behind it.</p>
            <h3 className="dialog__heading">If Something Goes Wrong</h3>
            <p className="dialog__text">Tell me. The repository is the place for it, and something I know about is something I can fix. madpomo comes as it is, without a warranty, which is the same line the Apache licence carries: in practice it means I cannot promise a fix by any particular date, or bring back work that is already gone from your device.</p>
            <h3 className="dialog__heading">Where Your Work Lives</h3>
            <p className="dialog__text">On this device, and nowhere else. Nothing you type is sent anywhere, so nobody can read it, and nobody can restore it for you either, me included, because I never have a copy. Export under //data writes everything to a file and import reads it back, so one export after a good stretch of work is enough to keep.</p>
            <h3 className="dialog__heading">The Code</h3>
            <p className="dialog__text">The source is public on GitHub under the Apache License 2.0. Read it, change it, build your own version on it, for free. Keep the licence and the credit with whatever you pass on. The one thing it does not hand over is the name: call your version something other than madpomo.</p>
            <h3 className="dialog__heading">Changes</h3>
            <p className="dialog__text">These terms change when the app does, and this window always shows the current text.</p>
          </>
        )}
        <div className="dialog__actions">
          <button type="button" className="btn btn--primary" onClick={() => setLegal(null)}>close</button>
        </div>
      </dialog>

      <dialog className="dialog" ref={importDialog} onClose={() => setPendingBackup(null)}>
        <h2 className="dialog__title">//import a backup</h2>
        <p className="dialog__hint">this replaces every task, pomodoro, column and setting here with the ones in the file. it cannot be undone.</p>
        <p className="dialog__task">{pendingBackup ? pendingBackup.summary : ""}</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setPendingBackup(null)}>keep my data</button>
          <button type="button" className="btn btn--outline-danger" onClick={applyBackup}>replace everything</button>
        </div>
      </dialog>

      <dialog className="dialog" ref={resetDialog} onClose={() => setResetting(false)}>
        <h2 className="dialog__title">//reset everything</h2>
        <p className="dialog__hint">this deletes every task, pomodoro, column and setting madpomo keeps on this device. it cannot be undone.</p>
        <div className="dialog__actions">
          <button type="button" className="btn" onClick={() => setResetting(false)}>keep my data</button>
          <button type="button" className="btn btn--outline-danger" onClick={wipeEverything}>reset everything</button>
        </div>
      </dialog>
    </>
  );
}
