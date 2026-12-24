import type { Platform } from '@meety-labs/nexus-client/core';
import { BrowserNotifications, BrowserSound } from '@meety-labs/nexus-client/browser';
import type { DesktopBridge } from '../shared/bridge';
import { isSeen, onSeen } from './seen';
import { thumbnail } from './thumbnail';

/** The place the communication client runs in: one window of the program. The main process
 * opens meetings, in the browser of the system or in a window of their own. */
export function desktopPlatform(bridge: DesktopBridge, deviceName: string) {
  let offered: string | null = null;
  const codeListeners = new Set<(code: string) => void>();

  const platform: Platform = {
    // Spread: client versions before `isSeen` take the page as read whenever it is visible, also in the tray.
    ...{ isSeen, onSeen },
    deviceName,
    isVisible: () => document.visibilityState === 'visible',
    onVisible: (listener) => {
      const changed = () => {
        if (document.visibilityState === 'visible') listener();
      };
      document.addEventListener('visibilitychange', changed);
      return () => document.removeEventListener('visibilitychange', changed);
    },
    onOnline: (listener) => {
      window.addEventListener('online', listener);
      return () => window.removeEventListener('online', listener);
    },
    onWake: (listener) => bridge.onWake(listener),
    becomesMeeting: false,
    // No page opens here: the main process opens the meeting when the server names it.
    openMeetingPage: () => {
      bridge.expectMeeting();
      return () => bridge.cancelMeeting();
    },
    onCode: (listener) => {
      codeListeners.add(listener);
      if (offered) listener(offered);
      return () => codeListeners.delete(listener);
    },
    forgetCode: () => {
      offered = null;
    },
    copy: (text) => navigator.clipboard.writeText(text),
    enter: () => undefined,
    leave: () => undefined,
    sound: new BrowserSound(),
    // A click on a call brings the window back, also out of the tray.
    notifications: new BrowserNotifications({ onClick: () => bridge.showWindow() }),
    // One window: nothing else of this program rings or shows calls.
    alone: (_name, signal, work) => (signal.aborted ? Promise.resolve() : work()),
    shareSilence: () => undefined,
    onSilence: () => () => undefined,
    thumbnail,
  };

  /** A code of an invitation that the person has pasted: offered to the sign-in, not used. */
  const offerCode = (code: string) => {
    offered = code;
    codeListeners.forEach((listener) => listener(code));
  };
  return { platform, offerCode };
}
