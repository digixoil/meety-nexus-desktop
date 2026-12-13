/** What the window may ask of the main process. Nothing else crosses: no file system, no shell, no
 * addresses to open (only meetings the server named), and never the device token. */

export interface DesktopState {
  /** The selected Nexus server, or `null` before one is chosen. */
  server: string | null;
  /** Whether a sign-in survives a restart: only with a protected store of the system. */
  savedSignIn: boolean;
  /** The suggested name of this device. */
  deviceName: string;
  versions: { desktop: string; electron: string; chrome: string };
}

export type SelectServerResult =
  { ok: true; server: string; code: string | null } | { ok: false; problem: string };

export interface DesktopBridge {
  state(): Promise<DesktopState>;
  /** An address of Nexus or an invitation link, as the person typed it. */
  selectServer(text: string): Promise<SelectServerResult>;
  /** Back to choosing a server. Only while signed out. */
  forgetServer(): Promise<void>;
  /** The person has just called or accepted: open the meeting when the server names it. */
  expectMeeting(): void;
  /** The call or accept has failed. */
  cancelMeeting(): void;
  /** The computer has slept. Returns what stops listening. */
  onWake(listener: () => void): () => void;
}

/** The names of the channels between window and main process. */
export const channels = {
  state: 'desktop:state',
  selectServer: 'desktop:select-server',
  forgetServer: 'desktop:forget-server',
  expectMeeting: 'desktop:expect-meeting',
  cancelMeeting: 'desktop:cancel-meeting',
  wake: 'desktop:wake',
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
