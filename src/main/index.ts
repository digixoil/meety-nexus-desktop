import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  ipcMain,
  net,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { readServerAddress } from '../shared/addresses.js';
import {
  appOrigin,
  appScheme,
  channels,
  isAppAddress,
  type DesktopState,
  type SelectServerResult,
} from '../shared/bridge.js';
import { serveApp } from './app-protocol.js';
import { defaultLimits, Gateway } from './gateway.js';
import { Meetings } from './meetings.js';
import { Profile, type Vault } from './profile.js';
import { runSmoke, smokeProfile, smokeServer } from './smoke.js';
import { createMainWindow, protectSession } from './window.js';

const here = dirname(fileURLToPath(import.meta.url));
const build = join(here, '..');
const version = (
  JSON.parse(readFileSync(join(build, '..', 'package.json'), 'utf8')) as { version: string }
).version;

// Before `ready`: the scheme of the own pages behaves like HTTPS, with fetch and streams.
protocol.registerSchemesAsPrivileged([
  {
    scheme: appScheme,
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

const smoke = smokeProfile(app.isPackaged);
if (smoke) {
  app.setPath('userData', smoke);
}
app.setAppUserModelId('se.digixoil.meety.nexus.desktop');

/** The system keyring, through the asynchronous interface of Electron. On Linux a plain-text
 * store (`basic_text`) counts as none. */
const vault: Vault = {
  async available() {
    if (!(await safeStorage.isAsyncEncryptionAvailable())) return false;
    return process.platform !== 'linux' || safeStorage.getSelectedStorageBackend() !== 'basic_text';
  },
  encrypt: (text) => safeStorage.encryptStringAsync(text),
  async decrypt(data) {
    const { result, shouldReEncrypt } = await safeStorage.decryptStringAsync(data);
    return { text: result, again: shouldReEncrypt };
  },
};

const systemNames: Partial<Record<NodeJS.Platform, string>> = {
  win32: 'Windows',
  linux: 'Linux',
  darwin: 'macOS',
};

let window: BrowserWindow | null = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWindow());
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(start);
}

function showWindow() {
  if (!window || window.isDestroyed()) {
    return;
  }
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

async function start() {
  const profile = new Profile(join(app.getPath('userData'), 'profile.json'), vault);
  const problem = await profile.load();
  if (problem) {
    console.warn(`Profile: ${problem}.`);
  }
  // In the smoke nothing opens; the smoke looks at what would have.
  const opened: string[] = [];
  const meetings = new Meetings((link) =>
    smoke ? opened.push(link) : void shell.openExternal(link),
  );
  const gateway = new Gateway(
    profile,
    (input, init) => net.fetch(String(input), init),
    defaultLimits,
    meetings,
  );
  const own = session.defaultSession;
  protectSession(own);
  own.protocol.handle(appScheme, serveApp(join(build, 'renderer'), gateway));

  /** Only the page of the own window may ask. */
  const fromWindow = (event: IpcMainInvokeEvent) => {
    const frame = event.senderFrame;
    return (
      window !== null &&
      event.sender === window.webContents &&
      frame !== null &&
      frame.parent === null &&
      isAppAddress(frame.url)
    );
  };
  const handle = <T>(channel: string, work: (...args: unknown[]) => Promise<T>) =>
    ipcMain.handle(channel, (event, ...args) => {
      if (!fromWindow(event)) throw new Error('Refused.');
      return work(...args);
    });

  handle(channels.state, async (): Promise<DesktopState> => ({
    server: profile.server,
    savedSignIn: profile.savedSignIn,
    deviceName: `Desktop on ${systemNames[process.platform] ?? process.platform}`,
    versions: {
      desktop: version,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
    },
  }));
  handle(channels.selectServer, async (text): Promise<SelectServerResult> => {
    const address = typeof text === 'string' ? readServerAddress(text) : null;
    if (!address) {
      return { ok: false, problem: 'Enter the address of a Nexus server, or paste an invitation.' };
    }
    if (profile.token !== null) {
      return { ok: false, problem: 'Sign out before choosing another server.' };
    }
    await profile.selectServer(address.origin);
    return { ok: true, server: address.origin, code: address.code };
  });
  handle(channels.forgetServer, async () => {
    if (profile.token !== null) throw new Error('Sign out first.');
    await profile.forgetAll();
  });
  handle(channels.expectMeeting, async () => meetings.expect());
  handle(channels.cancelMeeting, async () => meetings.cancel());
  powerMonitor.on('resume', () => window?.webContents.send(channels.wake));

  window = createMainWindow({
    preload: join(build, 'preload', 'index.cjs'),
    devTools: !app.isPackaged,
    openLink: (address) => {
      if (!meetings.request(address)) console.warn('Refused to open an address of the window.');
    },
  });
  window.on('closed', () => (window = null));
  await window.loadURL(`${appOrigin}/`);
  if (smoke) {
    const fixture = smokeServer();
    app.exit(await runSmoke(window, fixture && { ...fixture, opened: () => opened }));
  }
}
