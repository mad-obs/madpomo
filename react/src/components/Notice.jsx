import { useCallback, useEffect, useRef } from "react";
import { useMadpomo } from "../store.jsx";

/* ==========================================================================
   The message in the corner: a change that could not be saved, a pomodoro
   that ended while the app was closed, or an undo.

   The box is always on the page, empty, because a screen reader only
   announces text that is added to a region it already knows about.
   ========================================================================== */

const UNDO_MS = 10000;

export default function Notice() {
  const { notice, hideNotice, exportData } = useMadpomo();
  const boxRef = useRef(null);
  const timerRef = useRef(null);

  /* An undo that vanished under the pointer, or under the keyboard, would be
     worse than none, so the countdown stops while either is on it. */
  const countDown = useCallback(() => {
    clearTimeout(timerRef.current);
    const box = boxRef.current;
    if (!notice || !notice.undo || !box) return;
    if (box.matches(":hover") || box.contains(document.activeElement)) return;
    timerRef.current = setTimeout(hideNotice, UNDO_MS);
  }, [notice, hideNotice]);

  useEffect(() => {
    countDown();
    return () => clearTimeout(timerRef.current);
  }, [countDown]);

  const runUndo = useCallback(() => {
    const undo = notice && notice.undo;
    hideNotice();
    if (undo) undo();
  }, [notice, hideNotice]);

  useEffect(() => {
    if (!notice || !notice.undo) return undefined;

    function onKey(event) {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.key.toLowerCase() !== "z") return;
      if (event.target.closest && event.target.closest("input, textarea")) return;
      event.preventDefault();
      runUndo();
    }

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notice, runUndo]);

  const stop = () => clearTimeout(timerRef.current);
  const resume = () => setTimeout(countDown, 0);

  return (
    <div
      className="notice"
      role="status"
      ref={boxRef}
      onPointerEnter={stop}
      onPointerLeave={resume}
      onFocus={stop}
      onBlur={resume}
    >
      {notice ? (
        <>
          {/* the key makes a new message a new element: i18n.js translates
              what is added to the page, and a reader announces it */}
          <p className="notice__text" key={notice.text}>{notice.text}</p>
          {notice.undo ? <button type="button" className="btn" onClick={runUndo}>undo</button> : null}
          {notice.failedSave ? (
            <button type="button" className="btn btn--primary" onClick={exportData}>export</button>
          ) : null}
          <button type="button" className="btn btn--icon" aria-label="dismiss" onClick={hideNotice}>x</button>
        </>
      ) : null}
    </div>
  );
}
