/** What the window may ask of the main process. Nothing else crosses: no file system, no shell, no
 * addresses to open (only meetings the server named), and never the device token. */

/** What the person has chosen for this program on this computer. Off at first, except the check
 * for new versions. */
export interface DesktopPreferences {
  /** Closing the window keeps the program running in the tray, where calls still ring. */
  closeToTray: boolean;
  /** The program starts when the person signs in to the computer: in the tray if `closeToTray`
   * is on, otherwise with its window. */
  startAtLogin: boolean;
  /** Looks for a newer version now and then (installed builds only). */
  checkUpdates: boolean;
  /** Meetings open in a window of the program instead of the browser of the system. */
  meetingsHere: boolean;
}

/** The last look for a newer version. Nothing is downloaded: a new version is installed from its
 * release page. */
export interface UpdateState {
  /** `unsupported`: a development build. `idle`: not looked yet. */
  status: 'unsupported' | 'idle' | 'checking' | 'upToDate' | 'available' | 'failed';
  /** The newer version, when there is one. */
  version: string | null;
  /** When the last answer came, in milliseconds since 1970. */
  checkedAt: number | null;
  /** What the selected server says about this version; `null` before it has been asked. */
  server: ServerFit | null;
}

/** From the server's discovery document. `update`: this version does not work with the server.
 * `notice`: it works, and `version` is recommended. `older`: the server is older than this program;
 * messages may not work. */
export interface ServerFit {
  verdict: 'fits' | 'notice' | 'update' | 'older';
  /** The version that the server needs or recommends. */
  version: string | null;
  /** The server's own page with the releases, if it names one (https only). */
  releases: string | null;
}

export interface DesktopState {
  /** The selected Nexus server, or `null` before one is chosen. */
  server: string | null;
  /** Whether a sign-in survives a restart: only with a protected store of the system. */
  savedSignIn: boolean;
  /** The suggested name of this device. */
  deviceName: string;
  versions: { desktop: string; electron: string; chrome: string };
  preferences: DesktopPreferences;
  /** Whether this system and this build can start the program at login. */
  startAtLoginSupported: boolean;
  /** An invitation from a link that started the program (`https://host/#code=…`), once. */
  invitation: string | null;
  updates: UpdateState;
}

export type SelectServerResult =
  { ok: true; server: string; code: string | null } | { ok: false; problem: string };

export interface DesktopBridge {
  state(): Promise<DesktopState>;
  /** An address of Nexus or an invitation link, as the person typed it. */
  selectServer(text: string): Promise<SelectServerResult>;
  /** Back to choosing a server. Only while signed out, unless `evenSignedIn`: for a server that no
   * longer answers. The device then stays in that server's list until it is removed there. */
  forgetServer(evenSignedIn?: boolean): Promise<void>;
  /** The person has just called or accepted: open the meeting when the server names it. */
  expectMeeting(): void;
  /** The call or accept has failed. */
  cancelMeeting(): void;
  /** Returns what holds now: the system may refuse a change. */
  setPreferences(change: Partial<DesktopPreferences>): Promise<DesktopPreferences>;
  /** Brings the window to the front, also out of the tray. */
  showWindow(): void;
  /** Versions and state for a report of a problem: no token, code, link or history. */
  diagnostics(): Promise<string>;
  /** A link of the program has been opened while it runs. Returns what stops listening. */
  onInvitation(listener: (invitation: string) => void): () => void;
  /** The computer has slept. Returns what stops listening. */
  onWake(listener: () => void): () => void;
  /** Looks for a newer version now. */
  checkUpdates(): void;
  /** Opens the release page of the newer version in the browser of the system; for a version that
   * the server asks for, the page that the server names. */
  openUpdate(): void;
  /** The update state has changed. Returns what stops listening. */
  onUpdates(listener: (state: UpdateState) => void): () => void;
}

/** The names of the channels between window and main process. */
export const channels = {
  state: 'desktop:state',
  selectServer: 'desktop:select-server',
  forgetServer: 'desktop:forget-server',
  expectMeeting: 'desktop:expect-meeting',
  cancelMeeting: 'desktop:cancel-meeting',
  setPreferences: 'desktop:set-preferences',
  showWindow: 'desktop:show-window',
  diagnostics: 'desktop:diagnostics',
  invitation: 'desktop:invitation',
  wake: 'desktop:wake',
  updates: 'desktop:updates',
  checkUpdates: 'desktop:check-updates',
  openUpdate: 'desktop:open-update',
} as const;

/** The scheme and host of the window's own pages: they come from the program, not from a server. */
export const appScheme = 'nexus-app';
export const appOrigin = `${appScheme}://app`;

/** Whether an address belongs to the own pages. Compares scheme and host: for a scheme of its own,
 * `URL.origin` is `"null"` and cannot be compared. */
export function isAppAddress(address: string | undefined): boolean {
  if (address === undefined) {
    return false;
  }
  try {
    const url = new URL(address);
    return url.protocol === `${appScheme}:` && url.host === 'app' && !url.username && !url.password;
  } catch {
    return false;
  }
}
