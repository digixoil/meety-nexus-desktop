import { BrowserWindow, session, type DesktopCapturerSource, type Session } from 'electron';
import { isMeetingLink } from './meetings.js';
import type { ScreenPicker } from './screen-picker.js';

/** What a meeting needs. Everything else is refused: location, devices on USB, notifications, … */
const granted = new Set([
  'media', // camera and microphone
  'display-capture',
  'screen-wake-lock',
  'fullscreen',
  'speaker-selection',
  'clipboard-sanitized-write', // "Copy link"
]);

/** Whether the page may have `permission`: only the origin of the open meeting. */
export function mayUse(permission: string, from: string | undefined, meeting: string | null) {
  return granted.has(permission) && isFrom(from, meeting);
}

/** Whether an address belongs to the origin of the open meeting. */
export function isFrom(address: string | undefined, meeting: string | null) {
  if (!address || meeting === null) return false;
  try {
    return new URL(address).origin === meeting;
  } catch {
    return false;
  }
}

/** The window of a meeting: a page from a server, so it shares nothing with the program. A session
 * of its own, no preload script, no Node, only the origin of the link that the server gave. */
export class MeetingWindow {
  readonly #session: Session;
  readonly #icon: string;
  readonly #devTools: boolean;
  readonly #picker: Pick<ScreenPicker, 'ask'>;
  readonly #openInBrowser: (address: string) => void;
  #window: BrowserWindow | null = null;
  /** What the person has just chosen to share, for the one request that asked. */
  #chosen: DesktopCapturerSource | null = null;
  #origin: string | null = null;
  /** The call whose meeting is open; `null` for a meeting without a call. The link is no name for
   * it: the links of all meetings differ only in the part after `#`, which is never kept. */
  #call: string | null = null;

  constructor({
    icon,
    devTools,
    picker,
    openInBrowser,
  }: {
    icon: string;
    devTools: boolean;
    picker: Pick<ScreenPicker, 'ask'>;
    openInBrowser: (address: string) => void;
  }) {
    this.#icon = icon;
    this.#devTools = devTools;
    this.#picker = picker;
    this.#openInBrowser = openInBrowser;
    // Kept on disk: otherwise the person would have to enter a name for every meeting.
    this.#session = session.fromPartition('persist:meeting');
    this.#session.setPermissionRequestHandler((_contents, permission, decide, details) => {
      const window = this.#window;
      const allowed =
        window !== null &&
        details.isMainFrame &&
        mayUse(permission, details.requestingUrl, this.#origin);
      if (!allowed || permission !== 'display-capture') {
        decide(allowed);
        return;
      }
      // The question belongs here: a refusal then reaches the page as one. Refused only below, the
      // page would report a broken screen.
      void this.#picker.ask(window).then((source) => {
        this.#chosen = source;
        decide(source !== null);
      });
    });
    this.#session.setPermissionCheckHandler((_contents, permission, from) =>
      mayUse(permission, from, this.#origin),
    );
    this.#session.setDisplayMediaRequestHandler((request, give) => {
      const source = this.#chosen;
      this.#chosen = null;
      give(source && isFrom(request.securityOrigin, this.#origin) ? { video: source } : null);
    });
    this.#session.on('will-download', (event) => event.preventDefault());
  }

  get window() {
    return this.#window;
  }

  /** Opens the meeting of `call` in front. The same call again only comes to the front: a new link
   * would be a second connection. Another call, or a meeting without a call, takes the place of the
   * former, because a user has one call at a time. */
  open(link: string, call: string | null) {
    const { origin } = new URL(link);
    if (call !== null && this.#call === call && this.show()) return;
    this.#window?.destroy();
    const window = new BrowserWindow({
      width: 1100,
      height: 760,
      minWidth: 380,
      minHeight: 480,
      title: 'Meeting',
      icon: this.#icon,
      autoHideMenuBar: true,
      webPreferences: {
        session: this.#session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webSecurity: true,
        webviewTag: false,
        spellcheck: false,
        devTools: this.#devTools,
        // The meeting goes on while the window is behind others.
        backgroundThrottling: false,
        // Electron offers it but cannot show it. Without it, Meety floats a video instead.
        disableBlinkFeatures: 'DocumentPictureInPictureAPI',
      },
    });
    this.#window = window;
    this.#origin = origin;
    this.#call = call;
    window.on('closed', () => {
      if (this.#window === window) {
        this.#window = null;
        this.#origin = null;
        this.#call = null;
      }
    });
    const contents = window.webContents;
    const stay = (event: { preventDefault: () => void }, address: string) => {
      if (!isFrom(address, origin)) event.preventDefault();
    };
    contents.on('will-navigate', stay);
    contents.on('will-redirect', stay);
    contents.on('will-attach-webview', (event) => event.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      // Another page, such as "Feedback": in the browser of the system.
      if (isMeetingLink(url)) this.#openInBrowser(url);
      return { action: 'deny' };
    });
    // Closing the window leaves the meeting. Meety would ask first, but Electron shows no such
    // question, and the window would silently stay open.
    contents.on('will-prevent-unload', (event) => event.preventDefault());
    // Not reached: the browser of the system can say more about it, and may use another way.
    contents.on('did-fail-load', (_event, code, _text, _address, isMainFrame) => {
      const aborted = code === -3; // replaced by another navigation
      if (!isMainFrame || aborted || this.#window !== window) return;
      window.destroy();
      this.#openInBrowser(link);
    });
    contents.on('render-process-gone', () => window.destroy());
    window.loadURL(link).catch(() => undefined); // handled by `did-fail-load`
  }

  /** The meeting of a call that is no longer the ready one closes. One without a call stays. */
  keepOnly(call: string | null) {
    if (this.#window !== null && this.#call !== null && this.#call !== call) this.#window.destroy();
  }

  show() {
    const window = this.#window;
    if (!window) return false;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return true;
  }

  /** The sign-in has ended: the meeting too, and what its pages have stored. */
  async forget() {
    this.#window?.destroy();
    await this.#session.clearStorageData();
    await this.#session.clearCache();
  }
}
