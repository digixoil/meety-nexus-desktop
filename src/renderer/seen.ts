/** Whether somebody looks at the window: visible and with the focus. The windows of the program keep running in the
 * tray (`backgroundThrottling: false`), with which Electron reports the page as visible also when it is hidden; only
 * the focus tells. Messages count as read only then, and the system shows new ones otherwise, so a program left in
 * the tray lets the server wake the user's other devices. */
export const isSeen = () => document.visibilityState === 'visible' && document.hasFocus();

/** Calls `listener` each time the window comes to be seen. */
export function onSeen(listener: () => void) {
  const changed = () => {
    if (isSeen()) listener();
  };
  document.addEventListener('visibilitychange', changed);
  window.addEventListener('focus', changed);
  return () => {
    document.removeEventListener('visibilitychange', changed);
    window.removeEventListener('focus', changed);
  };
}
