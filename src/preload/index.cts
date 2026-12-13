// The only bridge between the window and the main process. A sandboxed preload script may load
// nothing but `electron`, so the channel names are repeated here; `src/shared/bridge.ts` holds them
// and the types, and a test compares both.
import electron = require('electron');
import type { DesktopBridge, UpdateState } from '../shared/bridge.js';

const { contextBridge, ipcRenderer } = electron;

const channels = {
  state: 'desktop:state',
  selectServer: 'desktop:select-server',
  forgetServer: 'desktop:forget-server',
  expectMeeting: 'desktop:expect-meeting',
  cancelMeeting: 'desktop:cancel-meeting',
  setPreferences: 'desktop:set-preferences',
  showWindow: 'desktop:show-window',
  diagnostics: 'desktop:diagnostics',
  invitation: 'desktop:invitation',
  wake: 'desktop:wake',
  updates: 'desktop:updates',
  checkUpdates: 'desktop:check-updates',
  openUpdate: 'desktop:open-update',
} as const;

const bridge: DesktopBridge = {
  state: () => ipcRenderer.invoke(channels.state),
  selectServer: (text) => ipcRenderer.invoke(channels.selectServer, String(text)),
  forgetServer: (evenSignedIn) => ipcRenderer.invoke(channels.forgetServer, evenSignedIn === true),
  expectMeeting: () => void ipcRenderer.invoke(channels.expectMeeting),
  cancelMeeting: () => void ipcRenderer.invoke(channels.cancelMeeting),
  setPreferences: (change) => ipcRenderer.invoke(channels.setPreferences, change),
  showWindow: () => void ipcRenderer.invoke(channels.showWindow),
  diagnostics: () => ipcRenderer.invoke(channels.diagnostics),
  onInvitation: (listener) => {
    const invited = (_event: unknown, invitation: unknown) => {
      if (typeof invitation === 'string') listener(invitation);
    };
    ipcRenderer.on(channels.invitation, invited);
    return () => {
      ipcRenderer.removeListener(channels.invitation, invited);
    };
  },
  onWake: (listener) => {
    const wake = () => listener();
    ipcRenderer.on(channels.wake, wake);
    return () => {
      ipcRenderer.removeListener(channels.wake, wake);
    };
  },
  checkUpdates: () => void ipcRenderer.invoke(channels.checkUpdates),
  openUpdate: () => void ipcRenderer.invoke(channels.openUpdate),
  onUpdates: (listener) => {
    const changed = (_event: unknown, state: unknown) => {
      if (typeof state === 'object' && state !== null) listener(state as UpdateState);
    };
    ipcRenderer.on(channels.updates, changed);
    return () => {
      ipcRenderer.removeListener(channels.updates, changed);
    };
  },
};

contextBridge.exposeInMainWorld('desktop', bridge);
