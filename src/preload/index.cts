// The only bridge between the window and the main process. A sandboxed preload script may load
// nothing but `electron`, so the channel names are repeated here; `src/shared/bridge.ts` holds them
// and the types, and a test compares both.
import electron = require('electron');
import type { DesktopBridge } from '../shared/bridge.js';

const { contextBridge, ipcRenderer } = electron;

const channels = {
  state: 'desktop:state',
  selectServer: 'desktop:select-server',
  forgetServer: 'desktop:forget-server',
  expectMeeting: 'desktop:expect-meeting',
  cancelMeeting: 'desktop:cancel-meeting',
  wake: 'desktop:wake',
} as const;

const bridge: DesktopBridge = {
  state: () => ipcRenderer.invoke(channels.state),
  selectServer: (text) => ipcRenderer.invoke(channels.selectServer, String(text)),
  forgetServer: () => ipcRenderer.invoke(channels.forgetServer),
  expectMeeting: () => void ipcRenderer.invoke(channels.expectMeeting),
  cancelMeeting: () => void ipcRenderer.invoke(channels.cancelMeeting),
  onWake: (listener) => {
    const wake = () => listener();
    ipcRenderer.on(channels.wake, wake);
    return () => {
      ipcRenderer.removeListener(channels.wake, wake);
    };
  },
};

contextBridge.exposeInMainWorld('desktop', bridge);
