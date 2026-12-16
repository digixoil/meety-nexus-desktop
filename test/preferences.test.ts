import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { autostartEntry } from '../src/main/login.js';
import { defaultPreferences, Preferences } from '../src/main/preferences.js';
import { Invitations } from '../src/renderer/invitations.js';

let folder: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'nexus-desktop-preferences-'));
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('preferences', () => {
  it('everything off at first, kept for the next run', async () => {
    const file = join(folder, 'preferences.json');
    const preferences = new Preferences(file);
    expect(await preferences.load()).toEqual(defaultPreferences);
    await preferences.change({ closeToTray: true });
    const next = new Preferences(file);
    expect(await next.load()).toEqual({
      closeToTray: true,
      startAtLogin: false,
      checkUpdates: true,
      meetingsHere: false,
    });
    if (process.platform !== 'win32') {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }
  });

  it.each(['not json', '[]', '{"closeToTray":"yes","startAtLogin":1}'])(
    'a damaged or foreign file counts as the defaults: %s',
    async (content) => {
      const file = join(folder, 'preferences.json');
      await writeFile(file, content);
      expect(await new Preferences(file).load()).toEqual(defaultPreferences);
    },
  );

  it('takes only known choices with true or false', async () => {
    const preferences = new Preferences(join(folder, 'preferences.json'));
    await preferences.load();
    const changed = await preferences.change({
      closeToTray: 'yes',
      startAtLogin: true,
      other: true,
    } as never);
    expect(changed).toEqual({
      closeToTray: false,
      startAtLogin: true,
      checkUpdates: true,
      meetingsHere: false,
    });
  });

  it('checks for updates unless turned off, also with a file from before the setting', async () => {
    const file = join(folder, 'preferences.json');
    await writeFile(file, '{"version":1,"closeToTray":true,"startAtLogin":false}');
    expect((await new Preferences(file).load()).checkUpdates).toBe(true);
    await new Preferences(file).change({ checkUpdates: false });
    expect((await new Preferences(file).load()).checkUpdates).toBe(false);
  });
});

describe('start at login on Linux', () => {
  it('writes an autostart entry, reads it back, removes it', async () => {
    const file = join(folder, 'autostart', 'meety-nexus-desktop.desktop');
    const entry = autostartEntry(file, '/opt/apps/Meety "Nexus".AppImage', 'Meety Nexus Desktop');
    expect(await entry.isOn()).toBe(false);
    await entry.set(true);
    expect(await entry.isOn()).toBe(true);
    const text = await readFile(file, 'utf8');
    expect(text).toContain('Exec="/opt/apps/Meety \\"Nexus\\".AppImage" --at-login\n');
    await entry.set(false);
    expect(await entry.isOn()).toBe(false);
  });

  it('an entry changed by somebody else does not count as on', async () => {
    const file = join(folder, 'meety-nexus-desktop.desktop');
    const entry = autostartEntry(file, '/opt/Meety.AppImage', 'Meety Nexus Desktop');
    await writeFile(file, '[Desktop Entry]\nExec=/somewhere/else\n');
    expect(await entry.isOn()).toBe(false);
  });
});

describe('invitations', () => {
  it('go to the screen that listens, or wait for the next', async () => {
    const invitations = new Invitations();
    invitations.offer('first');
    const got: string[] = [];
    const stop = invitations.listen((text) => got.push(text));
    await Promise.resolve();
    invitations.offer('second');
    stop();
    invitations.offer('third');
    expect(got).toEqual(['first', 'second']);
    const next: string[] = [];
    invitations.listen((text) => next.push(text));
    await Promise.resolve();
    expect(next).toEqual(['third']);
  });
});
