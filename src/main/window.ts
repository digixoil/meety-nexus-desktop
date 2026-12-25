import { BrowserWindow, type DownloadItem, type Event, type Session } from 'electron';
import { isAppAddress } from '../shared/bridge.js';
import { fileAddress } from './attachments.js';

/** What the program's own pages need. Everything else is refused. */
const granted = new Set([
  'notifications',
  'clipboard-sanitized-write', // "Copy link", "Copy"
]);

/** Whether a page may have `permission`: only the program's own pages. */
export function mayUseOwn(permission: string, from: string | undefined) {
  return granted.has(permission) && isAppAddress(from);
}

/** Only the program's own pages may run in its windows: no other address, no new windows, no
 * webviews. Of all permissions only those above, and only for the own pages. `download` decides
 * about downloads (downloads.ts); without it there are none. */
export function protectSession(
  session: Session,
  download: (event: Event, item: DownloadItem) => void = (event) => event.preventDefault(),
) {
  session.setPermissionRequestHandler((contents, permission, decide, details) =>
    decide(mayUseOwn(permission, details.requestingUrl) && isAppAddress(contents.getURL())),
  );
  session.setPermissionCheckHandler((_contents, permission, origin) =>
    mayUseOwn(permission, origin),
  );
  session.on('will-download', download);
}

/** `openLink`: the window asks to open an address elsewhere: a known meeting, or a file of a
 * conversation to show in a window of its own.
 * `hidden`: the window stays in the tray until the person shows it. */
export function createMainWindow({
  preload,
  devTools,
  icon,
  hidden,
  openLink,
}: {
  preload: string;
  devTools: boolean;
  icon: string;
  hidden: boolean;
  openLink: (address: string) => void;
}) {
  const window = new BrowserWindow({
    width: 1100,
    height: 760,
    minWidth: 380,
    minHeight: 480,
    show: false,
    title: 'Meety Nexus Desktop',
    icon,
    autoHideMenuBar: true,
    webPreferences: {
      preload,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webSecurity: true,
      webviewTag: false,
      spellcheck: false,
      devTools,
      // Calls arrive while the window is hidden or minimized.
      backgroundThrottling: false,
    },
  });
  const contents = window.webContents;
  contents.on('will-navigate', (event, address) => {
    // A file to show would replace the program; one to download does not.
    if (!isAppAddress(address) || fileAddress(address)?.inline) {
      event.preventDefault();
      openLink(address);
    }
  });
  contents.on('will-redirect', (event, address) => {
    if (!isAppAddress(address)) event.preventDefault();
  });
  contents.on('will-attach-webview', (event) => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    openLink(url);
    return { action: 'deny' };
  });
  if (!hidden) window.once('ready-to-show', () => window.show());
  return window;
}
