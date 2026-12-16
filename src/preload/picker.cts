// The bridge of the window for choosing a screen. The channel names are repeated here, as in
// `index.cts`; a test compares them with `src/shared/picker.ts`.
import electron = require('electron');
import type { PickerBridge } from '../shared/picker.js';

const { contextBridge, ipcRenderer } = electron;

const channels = {
  sources: 'picker:sources',
  choose: 'picker:choose',
} as const;

const bridge: PickerBridge = {
  sources: () => ipcRenderer.invoke(channels.sources),
  choose: (id) => void ipcRenderer.invoke(channels.choose, id),
};

contextBridge.exposeInMainWorld('picker', bridge);
