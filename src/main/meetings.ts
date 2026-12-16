/** Meetings open in the browser of the system, never in the program's window. Only links that the
 * server gave this device for the present sign-in are opened: the window cannot name others. */

const longestLink = 2048;
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

/** HTTPS, or HTTP on the own machine for development; no user name or password in it. */
export function isMeetingLink(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > longestLink) {
    return false;
  }
  try {
    const url = new URL(value);
    const secure = url.protocol === 'https:';
    const local = url.protocol === 'http:' && loopback.has(url.hostname);
    return (secure || local) && !url.username && !url.password && url.href === value;
  } catch {
    return false;
  }
}

export class Meetings {
  readonly #open: (link: string) => void;
  readonly #now: () => number;
  readonly #waiting: number;
  /** Only the latest: a user has one call at a time. */
  #known: { link: string; lifetime: AbortSignal } | null = null;
  #expectedUntil = 0;

  /** @param waiting Milliseconds after a call or an accept in which the meeting opens by itself. */
  constructor(open: (link: string) => void, now = () => Date.now(), waiting = 180_000) {
    this.#open = open;
    this.#now = now;
    this.#waiting = waiting;
  }

  /** The person has just called or accepted on this device: the meeting opens as soon as its link
   * is known. Without this, for example after a restart during a call, it opens only on request. */
  expect() {
    this.#expectedUntil = this.#now() + this.#waiting;
  }

  cancel() {
    this.#expectedUntil = 0;
  }

  /** The server has answered a request to join with this link. It is known until the
   * next one, or until `lifetime` ends. */
  learned(link: unknown, lifetime: AbortSignal) {
    if (!isMeetingLink(link) || lifetime.aborted) {
      return;
    }
    this.#known = { link, lifetime };
    if (this.#now() < this.#expectedUntil) {
      this.#expectedUntil = 0;
      this.#open(link);
    }
  }

  /** The window asks to open an address. Returns whether it was a known meeting. */
  request(address: string): boolean {
    if (this.#known?.link !== address || this.#known.lifetime.aborted) {
      return false;
    }
    this.#open(address);
    return true;
  }
}
