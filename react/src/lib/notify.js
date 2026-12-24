/* ==========================================================================
   madpomo (React): system notifications

   Asking for permission and showing one are in one place because the welcome
   window, the settings and the clock all need them.
   ========================================================================== */

import { WINDOWS_APP } from "./platform.js";
import { WINDOWS_TEXT } from "./windowsText.js";

export const BLOCKED_TEXT = WINDOWS_APP
  ? WINDOWS_TEXT.blocked
  : "notifications are blocked for madpomo. allow them in your browser or system settings.";

export const canNotify = () => "Notification" in window;

/* Only call this from a click: a browser ignores or punishes a page that asks
   by itself. Answers "granted", "denied" or "default" (closed unanswered). */
export function askToNotify() {
  if (!canNotify()) return Promise.resolve("denied");
  if (Notification.permission !== "default") return Promise.resolve(Notification.permission);
  return Notification.requestPermission();
}

/* In the Windows app `Notification` is the one the Tauri plugin puts in the
   page, so the same call raises a Windows notification.

   Chrome on Android refuses `new Notification()` and only takes them from the
   service worker. */
export function showNotification(title, body) {
  try {
    new Notification(title, { body });
  } catch (error) {
    if (!("serviceWorker" in navigator)) throw error;
    navigator.serviceWorker.ready
      .then((worker) => worker.showNotification(title, { body, icon: "./icon-192.png" }))
      .catch((reason) => console.warn("madpomo: could not show a notification.", reason));
  }
}
