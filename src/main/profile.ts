import { randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { isServerOrigin } from '../shared/addresses.js';

/** The protected store of the system for secrets (Keychain, DPAPI, a desktop keyring). */
export interface Vault {
  /** Whether secrets are protected at all. A plain-text store counts as none. */
  available(): Promise<boolean>;
  encrypt(text: string): Promise<Buffer>;
  /** `again`: encrypt it again, the key has changed. */
  decrypt(data: Buffer): Promise<{ text: string; again: boolean }>;
}

/** The token of a device is long and has only these characters. */
const tokenPattern = /^[\w-]{16,512}$/;

interface Stored {
  version: 1;
  server: string | null;
  /** Base64 of the encrypted token. */
  token: string | null;
}

/** The selected server and the token of this device. The token exists only here, in the main
 * process. Without a protected store it is kept in memory for this run only. Each change of server
 * or token ends a lifetime: requests of the old one are cancelled. */
export class Profile {
  readonly #file: string;
  readonly #vault: Vault;
  #server: string | null = null;
  #token: string | null = null;
  #protected = false;
  #life = new AbortController();
  /** Writes one after the other, so that an older one never overwrites a newer one. */
  #writing: Promise<void> = Promise.resolve();

  constructor(file: string, vault: Vault) {
    this.#file = file;
    this.#vault = vault;
  }

  get server() {
    return this.#server;
  }

  get token() {
    return this.#token;
  }

  /** Whether a sign-in survives a restart. */
  get savedSignIn() {
    return this.#protected;
  }

  /** Ends when the server or the token changes. */
  get lifetime() {
    return this.#life.signal;
  }

  /** Reads what the last run left. A damaged or foreign file counts as nothing; it stays until the
   * next change replaces it. Returns a problem for the log, or `null`. */
  async load(): Promise<string | null> {
    this.#protected = await this.#vault.available();
    let stored: unknown;
    try {
      stored = JSON.parse(await readFile(this.#file, 'utf8'));
    } catch (error) {
      return isMissing(error) ? null : 'the profile cannot be read';
    }
    if (!isStored(stored)) {
      return 'the profile has an unknown form';
    }
    this.#server = stored.server;
    if (stored.token === null || !this.#protected) {
      return null;
    }
    try {
      const { text, again } = await this.#vault.decrypt(Buffer.from(stored.token, 'base64'));
      if (!tokenPattern.test(text)) {
        return 'the saved sign-in is damaged';
      }
      this.#token = text;
      if (again) {
        await this.#save();
      }
      return null;
    } catch {
      // Perhaps the keyring is locked, or belongs to someone else. Signed out, the file stays.
      return 'the saved sign-in cannot be decrypted';
    }
  }

  /** Only while signed out. */
  async selectServer(origin: string) {
    if (this.#token !== null) {
      throw new Error('Sign out before choosing another server.');
    }
    if (!isServerOrigin(origin)) {
      throw new Error('Not an address of a server.');
    }
    this.#change(origin, null);
    await this.#save();
  }

  async signedIn(token: string) {
    if (!tokenPattern.test(token) || this.#server === null) {
      throw new Error('Not a token of a device.');
    }
    this.#change(this.#server, token);
    await this.#save();
  }

  /** Signed out, or the server no longer knows this device. The server stays selected. In memory
   * the token is gone at once, even if the file cannot be written. */
  async forgetToken() {
    if (this.#token !== null) {
      this.#change(this.#server, null);
      await this.#save();
    }
  }

  /** Back to the beginning: no server, no token. */
  async forgetAll() {
    this.#change(null, null);
    await this.#save();
  }

  #change(server: string | null, token: string | null) {
    this.#server = server;
    this.#token = token;
    this.#life.abort();
    this.#life = new AbortController();
  }

  #save() {
    const server = this.#server;
    const token = this.#token;
    const write = async () => {
      const saved =
        token !== null && this.#protected
          ? (await this.#vault.encrypt(token)).toString('base64')
          : null;
      const stored: Stored = { version: 1, server, token: saved };
      // A new file in the same folder, then renamed: a crash leaves the old or the new one.
      const temporary = `${this.#file}.${randomUUID()}.tmp`;
      try {
        await writeFile(temporary, JSON.stringify(stored), { mode: 0o600, flag: 'wx' });
        await rename(temporary, this.#file);
      } catch (error) {
        await rm(temporary, { force: true });
        throw error;
      }
    };
    const done = this.#writing.then(write, write);
    this.#writing = done.catch(() => undefined);
    return done;
  }
}

function isStored(value: unknown): value is Stored {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { version, server, token } = value as Record<string, unknown>;
  return (
    version === 1 &&
    (server === null || isServerOrigin(server)) &&
    (token === null || (typeof token === 'string' && token.length <= 4096))
  );
}

const isMissing = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT';
