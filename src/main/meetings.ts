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
  /** The call whose meeting it is; `null` for a meeting without a call. */
  call: string | null;
}

/** What Meety's page does when the person leaves: the program's own window closes; a tab of the
 * browser of the system closes or goes back to the web client of the server. */
export type Departure = 'close' | 'closeOrReturn';

export interface MeetingFollowers {
  /** The call that is ready now, as the server says it, or `null`: the meeting of any other call
   * is over for this program. */
  keepOnly?: (call: string | null) => void;
  /** Where meetings open now. */
  departure?: () => Departure;
}

export class Meetings {
  readonly #open: (link: string, call: string | null) => void;
  readonly #keepOnly: (call: string | null) => void;
  readonly #departure: () => Departure;
  readonly #now: () => number;
  readonly #waiting: number;
  /** Only the latest of each: a user has one call at a time, and sees one new meeting. */
  #ofCall: Known | null = null;
  #created: Known | null = null;
  #expectedUntil = 0;
  /** What the server last said about the ready call, within one sign-in (its lifetime): answers come back out of
   * order, and only a newer revision may change what is open. `ready` is `undefined` until the first answer. */
  #said: { lifetime: AbortSignal; revision: number; ready: string | null | undefined } | null =
    null;

  /** @param waiting Milliseconds after a call or an accept in which the meeting opens by itself. */
  constructor(
    open: (link: string, call: string | null) => void,
    now = () => Date.now(),
    waiting = 180_000,
    { keepOnly = () => undefined, departure = () => 'close' }: MeetingFollowers = {},
  ) {
    this.#open = open;
    this.#now = now;
    this.#waiting = waiting;
    this.#keepOnly = keepOnly;
    this.#departure = departure;
  }

  /** For a request to join: what the meeting's page does on leaving, by where it opens. */
  get departure(): Departure {
    return this.#departure();
  }

  /** The server has said which call is ready now (`null`: none), at `revision` of the user's calls. An answer older
   * than one already followed in this sign-in changes nothing: a late answer must not close a meeting that runs, nor
   * bring back a previous call. */
  current(call: string | null, revision: number, lifetime: AbortSignal) {
    const said = this.#saidIn(lifetime);
    if (revision < said.revision) return;
    said.revision = revision;
    said.ready = call;
    if (this.#ofCall !== null && this.#ofCall.call !== call) this.#ofCall = null;
    this.#keepOnly(call);
  }

  #saidIn(lifetime: AbortSignal) {
    if (this.#said?.lifetime !== lifetime) {
      this.#said = { lifetime, revision: -1, ready: undefined };
    }
    return this.#said;
  }

  /** The person has just called or accepted on this device: the meeting opens as soon as its link
   * is known. Without this, for example after a restart during a call, it opens only on request. */
  expect() {
    this.#expectedUntil = this.#now() + this.#waiting;
  }

  cancel() {
    this.#expectedUntil = 0;
  }

  /** The server has answered a request to join `call` with this link. It is known until the
   * next one, until the call is no longer the ready one, or until `lifetime` ends. */
  learned(link: unknown, lifetime: AbortSignal, call: string) {
    if (!isMeetingLink(link) || lifetime.aborted) {
      return;
    }
    // A late answer for a call that is no longer the ready one: its meeting is over for this program.
    const { ready } = this.#saidIn(lifetime);
    if (ready !== undefined && ready !== call) {
      return;
    }
    this.#ofCall = { link, lifetime, call };
    if (this.#now() < this.#expectedUntil) {
      this.#expectedUntil = 0;
      this.#open(link, call);
    }
  }

  /** The server has created a meeting without a call. It opens only on request, and a call that the
   * person waits for still opens its own. */
  created(link: unknown, lifetime: AbortSignal) {
    if (isMeetingLink(link) && !lifetime.aborted) {
      this.#created = { link, lifetime, call: null };
    }
  }

  /** The window asks to open an address. Returns whether it was a known meeting. */
  request(address: string): boolean {
    const known = [this.#ofCall, this.#created].find(
      (one) => one?.link === address && !one.lifetime.aborted,
    );
    if (!known) {
      return false;
    }
    this.#open(address, known.call);
    return true;
  }
}
