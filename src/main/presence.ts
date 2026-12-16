import { Menu, Tray, nativeImage, type BrowserWindow } from 'electron';

/** Where the program is when its window is closed. By default closing the window quits it. With
 * the tray chosen, the window only hides, calls still ring, and the tray brings it back or quits. */
export class Presence {
  readonly #icon: string;
  readonly #show: () => void;
  readonly #quit: () => void;
  #tray: Tray | null = null;
  #quitting = false;

  constructor({ icon, show, quit }: { icon: string; show: () => void; quit: () => void }) {
    this.#icon = icon;
    this.#show = show;
    this.#quit = quit;
  }

  get inTray() {
    return this.#tray !== null;
  }

  /** Closing hides the window while the tray is there, and closes it when the program quits. */
  attach(window: BrowserWindow) {
    window.on('close', (event) => {
      if (!this.#quitting && this.#tray) {
        event.preventDefault();
        window.hide();
      }
    });
  }

  /** Makes room for a meeting that has just opened in the browser: the system does not let the
   * browser come to the front by itself while this window has the focus. */
  stepAside(window: Pick<BrowserWindow, 'hide' | 'minimize'>) {
    if (this.inTray) window.hide();
    else window.minimize();
  }

  /** The program is quitting: windows may close. */
  quitting() {
    this.#quitting = true;
  }

  setTray(on: boolean) {
    if (on && !this.#tray) {
      const image = nativeImage.createFromPath(this.#icon).resize({ width: 32, height: 32 });
      const tray = new Tray(image);
      tray.setToolTip('Meety Nexus Desktop');
      tray.setContextMenu(
        Menu.buildFromTemplate([
          { label: 'Show', click: this.#show },
          { type: 'separator' },
          { label: 'Quit', click: this.#quit },
        ]),
      );
      tray.on('click', this.#show);
      this.#tray = tray;
    } else if (!on && this.#tray) {
      this.#tray.destroy();
      this.#tray = null;
      // Without the tray, a hidden window could not be reached any more.
      this.#show();
    }
  }
}
