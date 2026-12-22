import { BrowserWindow } from 'electron';
import { fileAddress } from './attachments.js';

/** Pictures, sound and video of conversations that the person opens "in a new tab": each in a
 * window of its own that shows only that file, without scripts and without the bridge, and that
 * goes nowhere else. They close when the sign-in ends. */
export class FileWindows {
  readonly #icon: string;
  readonly #open = new Set<BrowserWindow>();

  constructor(icon: string) {
    this.#icon = icon;
  }

  get count() {
    return this.#open.size;
  }

  /** Whether the address is such a file; only then a window opens. */
  open(address: string): boolean {
    if (!fileAddress(address)?.inline) return false;
    const window = new BrowserWindow({
      width: 960,
      height: 720,
      minWidth: 320,
      minHeight: 240,
      show: false,
      icon: this.#icon,
      autoHideMenuBar: true,
      backgroundColor: '#000000',
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        javascript: false,
        webSecurity: true,
        webviewTag: false,
        spellcheck: false,
        devTools: false,
      },
    });
    this.#open.add(window);
    window.on('closed', () => this.#open.delete(window));
    const contents = window.webContents;
    contents.on('will-navigate', (event) => event.preventDefault());
    contents.on('will-redirect', (event) => event.preventDefault());
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.once('ready-to-show', () => window.show());
    // A file that cannot be shown becomes a download, and the window has nothing to show.
    window.loadURL(address).catch(() => {
      if (!window.isDestroyed()) window.close();
    });
    return true;
  }

  closeAll() {
    for (const window of this.#open) window.close();
  }
}
