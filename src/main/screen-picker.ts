import { BrowserWindow, desktopCapturer, ipcMain, type DesktopCapturerSource } from 'electron';
import { appOrigin } from '../shared/bridge.js';
import { pickerChannels, type ShareSource } from '../shared/picker.js';

/** On Wayland the system itself asks what to share, when the sources are listed, and names only
 * that one: asking again would be a second question. */
function systemAsks() {
  return (
    process.platform === 'linux' &&
    (process.env.XDG_SESSION_TYPE ?? '').startsWith('wayland') &&
    Boolean(process.env.WAYLAND_DISPLAY)
  );
}

async function sources() {
  const list = (types: ('screen' | 'window')[]) =>
    desktopCapturer.getSources({ types, thumbnailSize: { width: 320, height: 200 } });
  if (systemAsks()) return list(['screen', 'window']);
  // One after the other: asked for both at once, X11 often leaves out the screens.
  const screens = await list(['screen']).catch(() => []);
  return [...screens, ...(await list(['window']).catch(() => []))];
}

/** Asks the person which screen or window to share; Electron has no such question of its own. */
export class ScreenPicker {
  readonly #preload: string;
  readonly #icon: string;
  #window: BrowserWindow | null = null;
  #sources: DesktopCapturerSource[] = [];
  #answer: ((source: DesktopCapturerSource | null) => void) | null = null;

  constructor({ preload, icon }: { preload: string; icon: string }) {
    this.#preload = preload;
    this.#icon = icon;
    ipcMain.handle(pickerChannels.sources, (event): ShareSource[] => {
      this.#onlyPicker(event.sender.id);
      return this.#sources.map((source) => ({
        id: source.id,
        name: source.name,
        kind: source.id.startsWith('screen:') ? 'screen' : 'window',
        picture: source.thumbnail.isEmpty() ? '' : source.thumbnail.toDataURL(),
      }));
    });
    ipcMain.handle(pickerChannels.choose, (event, id: unknown) => {
      this.#onlyPicker(event.sender.id);
      this.#finish(this.#sources.find((source) => source.id === id) ?? null);
    });
  }

  /** The window that asks at the moment, for the check of the program. */
  get window() {
    return this.#window;
  }

  /** The chosen source, or `null`. One question at a time. */
  async ask(parent: BrowserWindow): Promise<DesktopCapturerSource | null> {
    if (this.#answer) return null;
    const answer = new Promise<DesktopCapturerSource | null>((done) => (this.#answer = done));
    try {
      this.#sources = await sources();
      if (systemAsks()) this.#finish(this.#sources[0] ?? null);
      else if (parent.isDestroyed()) this.#finish(null);
      else await this.#show(parent);
    } catch {
      this.#finish(null);
    }
    return answer;
  }

  #finish(source: DesktopCapturerSource | null) {
    const answer = this.#answer;
    const window = this.#window;
    this.#answer = null;
    this.#window = null;
    this.#sources = [];
    answer?.(source);
    if (window && !window.isDestroyed()) window.destroy();
  }

  async #show(parent: BrowserWindow) {
    const window = new BrowserWindow({
      parent,
      modal: true,
      width: 720,
      height: 560,
      minWidth: 380,
      minHeight: 320,
      show: false,
      title: 'Share your screen',
      icon: this.#icon,
      autoHideMenuBar: true,
      minimizable: false,
      webPreferences: {
        preload: this.#preload,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
        spellcheck: false,
      },
    });
    this.#window = window;
    window.on('closed', () => {
      if (this.#window === window) this.#finish(null);
    });
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    await window.loadURL(`${appOrigin}/picker.html`);
    if (!window.isDestroyed()) window.show();
  }

  #onlyPicker(sender: number) {
    if (this.#window?.webContents.id !== sender) throw new Error('Refused.');
  }
}
