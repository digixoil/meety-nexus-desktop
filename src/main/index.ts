import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  app,
  BrowserWindow,
  ipcMain,
  Notification,
  powerMonitor,
  protocol,
  safeStorage,
  session,
  shell,
  type IpcMainInvokeEvent,
} from 'electron';
import { invitationScheme, readInvitationLink, readServerAddress } from '../shared/addresses.js';
import {
  appOrigin,
  appScheme,
  channels,
  isAppAddress,
  type DesktopPreferences,
  type DesktopState,
  type SelectServerResult,
} from '../shared/bridge.js';
import { serveApp } from './app-protocol.js';
import { Downloads } from './downloads.js';
import { FileWindows } from './file-window.js';
import { defaultLimits, Gateway, readLimited } from './gateway.js';
import {
  atLoginArgument,
  autostartEntry,
  systemLoginItem,
  unsupported,
  type LoginItem,
} from './login.js';
import { MeetingWindow } from './meeting-window.js';
import { Meetings } from './meetings.js';
import { Preferences } from './preferences.js';
import { Presence } from './presence.js';
import { Profile, type Vault } from './profile.js';
import { ScreenPicker } from './screen-picker.js';
import { judge, refusal, updatePage } from './server-check.js';
import { runSmoke, smokeProfile, smokeServer, smokeUpdates } from './smoke.js';
import { releasePage, releasesFeed, Updates } from './updates.js';
import { upstreamFetch } from './upstream.js';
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
let meetingWindow: MeetingWindow | null = null;
/** An invitation from a link of the program, until the window takes it. */
let invitation = invitationIn(process.argv);
/** The window has asked for its state, so it listens for invitations. */
let listening = false;

/** The arguments with which the system started the program, or started it again. */
function invitationIn(argv: readonly string[]) {
  for (const argument of argv) {
    const found = readInvitationLink(argument);
    if (found) return found;
  }
  return null;
}

/** The system starts the program at login only for an installed build. */
function loginItem(): LoginItem {
  if (!app.isPackaged) {
    return unsupported;
  }
  if (process.platform === 'win32' || process.platform === 'darwin') {
    return systemLoginItem(app); // macOS: no packages and no checks yet
  }
  if (process.platform === 'linux') {
    // The AppImage by its own path (the program inside lives only while it runs); a package by
    // the path it was installed to.
    const config = process.env.XDG_CONFIG_HOME || join(app.getPath('home'), '.config');
    const entry = join(config, 'autostart', 'meety-nexus-desktop.desktop');
    return autostartEntry(entry, process.env.APPIMAGE ?? process.execPath, 'Meety Nexus Desktop');
  }
  return unsupported;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    const found = invitationIn(argv);
    if (found && window && listening) window.webContents.send(channels.invitation, found);
    else if (found) invitation = found;
    showWindow();
  });
  if (app.isPackaged) app.setAsDefaultProtocolClient(invitationScheme);
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(start);
}

function showWindow() {
  if (!window || window.isDestroyed()) {
    // Closed while a meeting goes on in its own window.
    meetingWindow?.show();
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
  const preferences = new Preferences(join(app.getPath('userData'), 'preferences.json'));
  await preferences.load();
  const login = loginItem();
  if (login.supported) {
    // What the system says counts, also when the person changed it there.
    const atLogin = await login.isOn().catch(() => false);
    if (atLogin !== preferences.current.startAtLogin) {
      await preferences.change({ startAtLogin: atLogin }).catch(() => undefined);
    }
  }
  const icon = join(build, '..', 'assets', 'icon.png');
  const presence = new Presence({
    icon,
    show: showWindow,
    quit: () => app.quit(),
  });
  app.on('before-quit', () => presence.quitting());
  presence.setTray(preferences.current.closeToTray);

  // In the smoke nothing opens; the smoke looks at what would have.
  const opened: string[] = [];
  const announced: string[] = [];
  const openExternal = (address: string) =>
    smoke ? opened.push(address) : void shell.openExternal(address);

  // New versions: asked of the releases of this program only, in a session of its own, without
  // anything of the Nexus sign-in. Installed builds only; the smoke brings a stand-in.
  const feed = smoke ? smokeUpdates() : app.isPackaged ? releasesFeed : null;
  const updateSession = session.fromPartition('updates', { cache: false });
  const updates = new Updates(
    {
      installed: version,
      async ask() {
        const answer = await updateSession.fetch(feed ?? '', {
          headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `meety-nexus-desktop/${version}`,
          },
          redirect: 'error',
          signal: AbortSignal.timeout(15_000),
        });
        if (answer.status === 404) return { status: 404, body: null };
        if (answer.status !== 200) return null;
        const text = new TextDecoder().decode(await readLimited(answer.body, 256 * 1024));
        return { status: 200, body: JSON.parse(text) as unknown };
      },
      now: () => Date.now(),
      later: (ms, run) => {
        const timer = setTimeout(run, ms);
        return () => clearTimeout(timer);
      },
      random: () => Math.random(),
      announce: (newer) => {
        if (smoke || !Notification.isSupported()) {
          announced.push(newer);
          return;
        }
        const note = new Notification({
          title: 'Update available',
          body: `Meety Nexus Desktop ${newer}`,
        });
        note.on('click', () => openExternal(releasePage(newer)));
        note.show();
      },
      onChange: (state) => {
        if (window && listening) window.webContents.send(channels.updates, state);
      },
    },
    feed !== null,
  );
  updates.enable(preferences.current.checkUpdates);
  app.on('before-quit', () => updates.stop());
  const picker = new ScreenPicker({ preload: join(build, 'preload', 'picker.cjs'), icon });
  const ownWindow = new MeetingWindow({
    icon,
    devTools: !app.isPackaged,
    picker,
    openInBrowser: openExternal,
  });
  meetingWindow = ownWindow;
  const openMeeting = (link: string, call: string | null) => {
    if (preferences.current.meetingsHere) {
      ownWindow.open(link, call);
    } else if (smoke) {
      opened.push(link);
    } else {
      shell.openExternal(link).then(
        () => {
          if (window && !window.isDestroyed()) presence.stepAside(window);
        },
        () => console.warn('The meeting did not open in the browser.'),
      );
    }
  };
  const meetings = new Meetings(openMeeting, undefined, undefined, {
    keepOnly: (call) => ownWindow.keepOnly(call),
    departure: () => (preferences.current.meetingsHere ? 'close' : 'closeOrReturn'),
  });
  const fileWindows = new FileWindows(icon);
  // Signed out: nothing of the meetings stays. Files shown were of the sign-in that ended.
  const followSignIn = () =>
    profile.lifetime.addEventListener(
      'abort',
      () => {
        fileWindows.closeAll();
        if (profile.token === null) void ownWindow.forget();
        setImmediate(followSignIn); // the next lifetime begins after this event
      },
      { once: true },
    );
  followSignIn();
  // What the selected server says about this version: at the start, when a server is chosen, after
  // the computer slept, and when the server refuses a request as too old (at most once a minute).
  let lastCheck = 0;
  const checkServer = async () => {
    lastCheck = Date.now();
    const said = await gateway.discovery();
    if (said !== null) updates.serverSays(judge(said, version));
  };
  const gateway = new Gateway(profile, upstreamFetch, defaultLimits, meetings, {
    client: `desktop/${version}`,
    tooOld: () => {
      if (Date.now() - lastCheck > 60_000) void checkServer();
    },
  });
  if (profile.server !== null) void checkServer();
  const own = session.defaultSession;
  // In the smoke, files go to the profile folder and nothing is announced.
  const saved: string[] = [];
  const smokeDownloads = smoke ? join(smoke, 'downloads') : null;
  if (smokeDownloads) mkdirSync(smokeDownloads, { recursive: true });
  const tell = (title: string, body: string, click?: () => void) => {
    if (!Notification.isSupported()) return;
    const note = new Notification({ title, body });
    if (click) note.on('click', click);
    note.show();
  };
  const downloads = new Downloads({
    folder: () => smokeDownloads ?? app.getPath('downloads'),
    exists: existsSync,
    saved: (path) => {
      if (smoke) saved.push(path);
      else tell('Downloaded', basename(path), () => shell.showItemInFolder(path));
    },
    failed: (name) => {
      if (!smoke) tell('Download failed', name);
    },
  });
  protectSession(own, downloads.take);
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

  handle(channels.state, async (): Promise<DesktopState> => {
    listening = true;
    const offered = invitation;
    invitation = null;
    return {
      server: profile.server,
      savedSignIn: profile.savedSignIn,
      deviceName: `Desktop on ${systemNames[process.platform] ?? process.platform}`,
      versions: {
        desktop: version,
        electron: process.versions.electron,
        chrome: process.versions.chrome,
      },
      preferences: preferences.current,
      startAtLoginSupported: login.supported,
      invitation: offered,
      updates: updates.state,
    };
  });
  handle(channels.selectServer, async (text): Promise<SelectServerResult> => {
    const address = typeof text === 'string' ? readServerAddress(text) : null;
    if (!address) {
      return { ok: false, problem: 'Enter the address of a Nexus server, or paste an invitation.' };
    }
    if (profile.token !== null) {
      return { ok: false, problem: 'Sign out before choosing another server.' };
    }
    // Before anything is stored: a server that this version does not work with is not chosen.
    const said = await gateway.discovery(address.origin);
    const server = said === null ? null : judge(said, version);
    const refused = server === null ? null : refusal(server);
    if (refused !== null) {
      return { ok: false, problem: refused };
    }
    await profile.selectServer(address.origin);
    updates.serverSays(server);
    return { ok: true, server: address.origin, code: address.code };
  });
  handle(channels.forgetServer, async (evenSignedIn) => {
    if (profile.token !== null && evenSignedIn !== true) throw new Error('Sign out first.');
    await profile.forgetAll();
    updates.serverSays(null);
  });
  handle(channels.setPreferences, async (change): Promise<DesktopPreferences> => {
    const asked =
      typeof change === 'object' && change !== null ? (change as Record<string, unknown>) : {};
    const next: Partial<DesktopPreferences> = {};
    if (typeof asked.closeToTray === 'boolean') next.closeToTray = asked.closeToTray;
    if (typeof asked.checkUpdates === 'boolean') next.checkUpdates = asked.checkUpdates;
    if (typeof asked.meetingsHere === 'boolean') next.meetingsHere = asked.meetingsHere;
    if (typeof asked.startAtLogin === 'boolean' && login.supported) {
      await login.set(asked.startAtLogin).catch(() => undefined);
      next.startAtLogin = await login.isOn().catch(() => false);
    }
    const result = await preferences.change(next);
    presence.setTray(result.closeToTray);
    updates.enable(result.checkUpdates);
    return result;
  });
  handle(channels.showWindow, async () => showWindow());
  handle(channels.diagnostics, async () =>
    [
      `Meety Nexus Desktop ${version}`,
      `Electron ${process.versions.electron}, Chromium ${process.versions.chrome}, Node.js ${process.versions.node}`,
      `System: ${process.platform} ${process.getSystemVersion()} ${process.arch}`,
      `Server: ${profile.server ?? 'none'}`,
      `Meety Nexus: ${(await gateway.serverVersion(3_000)) ?? 'unknown'}`,
      `Signed in: ${profile.token !== null ? 'yes' : 'no'}`,
      `Sign-in kept after quitting: ${profile.savedSignIn ? 'yes' : 'no'}` +
        (process.platform === 'linux'
          ? ` (store: ${safeStorage.getSelectedStorageBackend()})`
          : ''),
      `Meetings: ${preferences.current.meetingsHere ? 'own window' : 'browser'}`,
      `Tray: ${preferences.current.closeToTray ? 'on' : 'off'}`,
      `Start at login: ${login.supported ? (preferences.current.startAtLogin ? 'on' : 'off') : 'not available'}`,
      `Updates: ${updates.state.status === 'unsupported' ? 'not available' : `${preferences.current.checkUpdates ? 'on' : 'off'}, ${updates.state.status}`}`,
      '',
    ].join('\n'),
  );
  handle(channels.expectMeeting, async () => meetings.expect());
  handle(channels.cancelMeeting, async () => meetings.cancel());
  handle(channels.checkUpdates, async () => void updates.check());
  handle(channels.openUpdate, async () => {
    const { server } = updates.state;
    if (server !== null && (server.verdict === 'update' || server.verdict === 'notice')) {
      openExternal(updatePage(server));
      return;
    }
    const newer = updates.state.version;
    if (newer !== null) openExternal(releasePage(newer));
  });
  powerMonitor.on('resume', () => {
    window?.webContents.send(channels.wake);
    updates.wake();
    if (profile.server !== null) void checkServer();
  });

  window = createMainWindow({
    preload: join(build, 'preload', 'index.cjs'),
    devTools: !app.isPackaged,
    icon,
    // Started at login with the tray: it waits there.
    hidden: process.argv.includes(atLoginArgument) && presence.inTray,
    openLink: (address) => {
      if (!fileWindows.open(address) && !meetings.request(address)) {
        console.warn('Refused to open an address of the window.');
      }
    },
  });
  presence.attach(window);
  window.on('closed', () => {
    window = null;
    listening = false;
  });
  await window.loadURL(`${appOrigin}/`);
  if (smoke) {
    const fixture = smokeServer();
    app.exit(
      await runSmoke(
        window,
        fixture && {
          ...fixture,
          opened: () => opened,
          streams: () => gateway.openStreams,
          downloaded: () => saved,
          fileWindows: () => fileWindows.count,
          announced: () => announced,
        },
        { show: showWindow, openMeeting, meetingWindow: ownWindow, picker },
      ),
    );
  }
}
