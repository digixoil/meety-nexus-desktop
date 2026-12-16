import type { DesktopPreferences } from '../shared/bridge.js';
import { PrivateFile } from './files.js';

export const defaultPreferences: DesktopPreferences = {
  closeToTray: false,
  startAtLogin: false,
  checkUpdates: true,
  meetingsHere: false,
};

export class Preferences {
  readonly #file: PrivateFile;
  #current: DesktopPreferences = defaultPreferences;

  constructor(file: string) {
    this.#file = new PrivateFile(file);
  }

  get current(): DesktopPreferences {
    return this.#current;
  }

  /** A missing, damaged or foreign file counts as the defaults. */
  async load() {
    try {
      const text = await this.#file.read();
      const stored: unknown = text === null ? null : JSON.parse(text);
      if (typeof stored === 'object' && stored !== null) {
        const { closeToTray, startAtLogin, checkUpdates, meetingsHere } = stored as Record<
          string,
          unknown
        >;
        this.#current = {
          closeToTray: closeToTray === true,
          startAtLogin: startAtLogin === true,
          // On unless turned off: also for a file written before the setting existed.
          checkUpdates: checkUpdates !== false,
          meetingsHere: meetingsHere === true,
        };
      }
    } catch {
      this.#current = defaultPreferences;
    }
    return this.#current;
  }

  async change(change: Partial<DesktopPreferences>) {
    const next = { ...this.#current };
    for (const key of Object.keys(defaultPreferences) as (keyof DesktopPreferences)[]) {
      const value = change[key];
      if (typeof value === 'boolean') next[key] = value;
    }
    this.#current = next;
    await this.#file.write(() => JSON.stringify({ version: 1, ...next }));
    return next;
  }
}
