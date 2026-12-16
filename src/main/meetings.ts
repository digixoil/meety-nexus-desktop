/** When which meeting opens; where it opens is the choice of the person. Only links that the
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

interface Known {
  link: string;
  lifetime: AbortSignal;
}

export class Meetings {
  readonly #open: (link: string) => void;
  readonly #now: () => number;
  readonly #waiting: number;
  /** Only the latest of each: a user has one call at a time, and sees one new meeting. */
  #ofCall: Known | null = null;
  #created: Known | null = null;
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
    this.#ofCall = { link, lifetime };
    if (this.#now() < this.#expectedUntil) {
      this.#expectedUntil = 0;
      this.#open(link);
    }
  }

  /** The server has created a meeting without a call. It opens only on request, and a call that the
   * person waits for still opens its own. */
  created(link: unknown, lifetime: AbortSignal) {
    if (isMeetingLink(link) && !lifetime.aborted) {
      this.#created = { link, lifetime };
    }
  }

  /** The window asks to open an address. Returns whether it was a known meeting. */
  request(address: string): boolean {
    const known = [this.#ofCall, this.#created].some(
      (one) => one?.link === address && !one.lifetime.aborted,
    );
    if (!known) {
      return false;
    }
    this.#open(address);
    return true;
  }
}
