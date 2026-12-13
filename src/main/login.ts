import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** Starting the program when the person signs in to the computer. Where the program cannot do it
 * reliably, it says so instead of pretending. */
export interface LoginItem {
  readonly supported: boolean;
  /** What the system says now, not what was asked. */
  isOn(): Promise<boolean>;
  set(on: boolean): Promise<void>;
}

/** The argument with which the system starts the program at login. */
export const atLoginArgument = '--at-login';

export const unsupported: LoginItem = {
  supported: false,
  isOn: async () => false,
  set: async () => undefined,
};

/** Windows (and later macOS): the login items of the system, through Electron. */
export function systemLoginItem(app: {
  getLoginItemSettings(options?: { args?: string[] }): { openAtLogin: boolean };
  setLoginItemSettings(settings: { openAtLogin: boolean; args?: string[] }): void;
}): LoginItem {
  const args = [atLoginArgument];
  return {
    supported: true,
    isOn: async () => app.getLoginItemSettings({ args }).openAtLogin,
    set: async (on) => app.setLoginItemSettings({ openAtLogin: on, args }),
  };
}

/** Linux: an entry in the autostart folder of the desktop (XDG), for an AppImage whose path is
 * known. Other Linux packages and development builds are not supported. */
export function autostartEntry(file: string, executable: string, name: string): LoginItem {
  const quoted = `"${executable.replace(/(["\\`$])/g, '\\$1')}"`;
  const text = [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${name}`,
    `Exec=${quoted} ${atLoginArgument}`,
    'X-GNOME-Autostart-enabled=true',
    'NoDisplay=true',
    '',
  ].join('\n');
  return {
    supported: true,
    isOn: async () => {
      try {
        return (await readFile(file, 'utf8')) === text;
      } catch {
        return false;
      }
    },
    set: async (on) => {
      if (on) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, text, { mode: 0o644 });
      } else {
        await rm(file, { force: true });
      }
    },
  };
}
