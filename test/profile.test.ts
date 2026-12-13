import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Profile, type Vault } from '../src/main/profile.js';

const token = 'a'.repeat(32);
const server = 'https://nexus.example.com';

/** Reversible, and visibly so: the file must never hold the token itself. */
function fakeVault({ available = true, again = false, broken = false } = {}): Vault {
  return {
    available: async () => available,
    encrypt: async (text) => Buffer.from(`sealed:${[...text].reverse().join('')}`),
    decrypt: async (data) => {
      if (broken) throw new Error('locked');
      const text = data.toString();
      if (!text.startsWith('sealed:')) throw new Error('foreign');
      return { text: [...text.slice(7)].reverse().join(''), again };
    },
  };
}

let folder: string;
let file: string;

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'nexus-desktop-profile-'));
  file = join(folder, 'profile.json');
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

async function signedIn(vault = fakeVault()) {
  const profile = new Profile(file, vault);
  await profile.load();
  await profile.selectServer(server);
  await profile.signedIn(token);
  return profile;
}

describe('the profile', () => {
  it('starts empty without a file', async () => {
    const profile = new Profile(file, fakeVault());
    expect(await profile.load()).toBeNull();
    expect(profile.server).toBeNull();
    expect(profile.token).toBeNull();
  });

  it('keeps server and sign-in for the next run, the token only encrypted', async () => {
    await signedIn();
    const saved = await readFile(file, 'utf8');
    expect(saved).not.toContain(token);
    if (process.platform !== 'win32') {
      expect((await stat(file)).mode & 0o777).toBe(0o600);
    }
    const next = new Profile(file, fakeVault());
    expect(await next.load()).toBeNull();
    expect(next.server).toBe(server);
    expect(next.token).toBe(token);
    expect(next.savedSignIn).toBe(true);
    expect((await readdir(folder)).filter((name) => name.endsWith('.tmp'))).toEqual([]);
  });

  it('without a protected store the sign-in lasts only this run', async () => {
    const profile = await signedIn(fakeVault({ available: false }));
    expect(profile.token).toBe(token);
    expect(profile.savedSignIn).toBe(false);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({ version: 1, server, token: null });
    const next = new Profile(file, fakeVault({ available: false }));
    await next.load();
    expect(next.server).toBe(server);
    expect(next.token).toBeNull();
  });

  it('encrypts again when the store asks for it', async () => {
    await signedIn();
    const before = await readFile(file, 'utf8');
    await writeFile(file, before.replace('"version":1', '"version":1 '));
    const next = new Profile(file, fakeVault({ again: true }));
    expect(await next.load()).toBeNull();
    expect(await readFile(file, 'utf8')).toBe(before);
  });

  it.each([
    ['not json', 'the profile cannot be read'],
    [JSON.stringify({ version: 2, server, token: null }), 'the profile has an unknown form'],
    [
      JSON.stringify({ version: 1, server: 'http://nexus.example.com', token: null }),
      'the profile has an unknown form',
    ],
  ])('a damaged file counts as nothing: %s', async (content, problem) => {
    await writeFile(file, content);
    const profile = new Profile(file, fakeVault());
    expect(await profile.load()).toBe(problem);
    expect(profile.server).toBeNull();
    expect(await readFile(file, 'utf8')).toBe(content);
  });

  it('a sign-in that cannot be decrypted leaves the server selected and the file as it is', async () => {
    await signedIn();
    const before = await readFile(file, 'utf8');
    const next = new Profile(file, fakeVault({ broken: true }));
    expect(await next.load()).toBe('the saved sign-in cannot be decrypted');
    expect(next.server).toBe(server);
    expect(next.token).toBeNull();
    expect(await readFile(file, 'utf8')).toBe(before);
  });

  it('another server only while signed out', async () => {
    const profile = await signedIn();
    await expect(profile.selectServer('https://other.example.com')).rejects.toThrow();
    await profile.forgetToken();
    await profile.selectServer('https://other.example.com');
    expect(profile.server).toBe('https://other.example.com');
  });

  it('refuses what is not a server or a token', async () => {
    const profile = new Profile(file, fakeVault());
    await profile.load();
    await expect(profile.signedIn(token)).rejects.toThrow();
    await expect(profile.selectServer('http://nexus.example.com')).rejects.toThrow();
    await profile.selectServer(server);
    await expect(profile.signedIn('short')).rejects.toThrow();
    await expect(profile.signedIn(`${token}\n`)).rejects.toThrow();
  });

  it('each change ends the lifetime of the requests before it', async () => {
    const profile = await signedIn();
    const before = profile.lifetime;
    await profile.forgetToken();
    expect(before.aborted).toBe(true);
    expect(profile.lifetime.aborted).toBe(false);
    expect(profile.server).toBe(server);
    await profile.forgetAll();
    expect(profile.server).toBeNull();
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual({
      version: 1,
      server: null,
      token: null,
    });
  });

  it('the last change wins on disk', async () => {
    const profile = new Profile(file, fakeVault());
    await profile.load();
    await Promise.all([
      profile.selectServer('https://one.example.com'),
      profile.selectServer('https://two.example.com'),
      profile.selectServer(server),
    ]);
    expect(JSON.parse(await readFile(file, 'utf8')).server).toBe(server);
  });
});
