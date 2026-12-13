import { BrowserWindow, type Session } from 'electron';
import { isAppAddress } from '../shared/bridge.js';

/** Only the program's own pages may run in its windows: no other address, no new windows, no
 * webviews. Of all permissions only notifications, and only for the own pages. */
export function protectSession(session: Session) {
  session.setPermissionRequestHandler((contents, permission, decide, details) =>
    decide(
      permission === 'notifications' &&
        isAppAddress(details.requestingUrl) &&
        isAppAddress(contents.getURL()),
    ),
  );
  session.setPermissionCheckHandler(
    (_contents, permission, origin) => permission === 'notifications' && isAppAddress(origin),
  );
  session.on('will-download', (event) => event.preventDefault());
}

/** `openLink`: the window asks to open an address elsewhere; only known meetings open.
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
    if (!isAppAddress(address)) {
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
