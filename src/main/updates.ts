import type { UpdateState } from '../shared/bridge.js';

/** Where newer versions are published: the releases of this program on GitHub, nothing else. */
export const releasesFeed =
  'https://api.github.com/repos/russlank/meety-nexus-desktop/releases/latest';
const releasePages = 'https://github.com/russlank/meety-nexus-desktop/releases/tag/v';

/** The page of a release, built from its checked version: never an address from the answer. */
export function releasePage(version: string): string {
  return releasePages + version;
}

const stable = /^v?(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/u;

/** `[major, minor, patch, prerelease]` of a version such as `0.1.0` or `0.1.0-dev`. */
function parts(version: string): [number, number, number, boolean] | null {
  const match = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})(-[0-9A-Za-z.-]+)?$/u.exec(version);
  return match
    ? [Number(match[1]), Number(match[2]), Number(match[3]), match[4] !== undefined]
    : null;
}

/** Whether `offered` (a stable version) is newer than `installed`; `0.1.0` is newer than `0.1.0-dev`. */
export function isNewer(offered: string, installed: string): boolean {
  const a = parts(offered);
  const b = parts(installed);
  if (!a || !b || a[3]) return false;
  for (let index = 0; index < 3; index++) {
    if (a[index] !== b[index]) return (a[index] as number) > (b[index] as number);
  }
  return b[3];
}

/** The stable version that the answer of GitHub names, or `null` for anything else. */
export function offeredVersion(answer: unknown): string | null {
  if (typeof answer !== 'object' || answer === null) return null;
  const { tag_name: tag, draft, prerelease } = answer as Record<string, unknown>;
  if (draft !== false || prerelease !== false || typeof tag !== 'string') return null;
  const match = stable.exec(tag);
  return match ? `${match[1]}.${match[2]}.${match[3]}` : null;
}

export interface UpdateDependencies {
  /** The installed version. */
  installed: string;
  /** Asks the feed; `null` when the answer was not 200 or 404, or too large. */
  ask: () => Promise<{ status: number; body: unknown } | null>;
  now: () => number;
  /** Waits; returns what cancels the wait. */
  later: (ms: number, run: () => void) => () => void;
  random: () => number;
  /** Tells the person once about a new version. */
  announce: (version: string) => void;
  onChange: (state: UpdateState) => void;
}

const minute = 60_000;
const hour = 60 * minute;
/** Soon after the start, so that the person learns of a new version while they are there, but without
 * holding up the start. */
const firstDelay = (random: number) => 5_000 + random * 10_000;
/** Between checks: 8 hours, give or take one. */
const interval = (random: number) => 7 * hour + random * 2 * hour;
/** After a failure: 30 minutes, doubled each time, at most the interval. */
const retry = (failures: number) => Math.min(30 * minute * 2 ** (failures - 1), 8 * hour);

/** Checks for a newer version and says so. It never downloads or installs anything: without a
 * verified signature of the publisher, the person installs a new version from its release page.
 * One check at a time; off when the person turns it off. */
export class Updates {
  readonly #deps: UpdateDependencies;
  #state: UpdateState;
  #enabled = false;
  #running: Promise<void> | null = null;
  #cancel: (() => void) | null = null;
  #due = 0;
  #failures = 0;
  readonly #announced = new Set<string>();

  constructor(deps: UpdateDependencies, supported: boolean) {
    this.#deps = deps;
    this.#state = {
      status: supported ? 'idle' : 'unsupported',
      version: null,
      checkedAt: null,
      server: null,
    };
  }

  get state(): UpdateState {
    return this.#state;
  }

  /** What the selected server says, also for a development build; `null` when no server is selected. */
  serverSays(server: UpdateState['server']) {
    this.#set({ server });
  }

  /** Turns the checks on or off; on means a first check soon after. */
  enable(on: boolean) {
    if (this.#state.status === 'unsupported' || on === this.#enabled) return;
    this.#enabled = on;
    this.#cancel?.();
    this.#cancel = null;
    if (on) this.#schedule(firstDelay(this.#deps.random()));
  }

  /** After the computer has slept: a check that fell due meanwhile runs now. */
  wake() {
    if (this.#enabled && this.#running === null && this.#deps.now() >= this.#due) {
      this.#schedule(0);
    }
  }

  /** On request of the person: at once, also when the checks are off. */
  check(): Promise<void> {
    if (this.#state.status === 'unsupported') return Promise.resolve();
    this.#running ??= this.#run().finally(() => (this.#running = null));
    return this.#running;
  }

  stop() {
    this.#enabled = false;
    this.#cancel?.();
    this.#cancel = null;
  }

  #schedule(ms: number) {
    this.#cancel?.();
    this.#due = this.#deps.now() + ms;
    this.#cancel = this.#deps.later(ms, () => {
      this.#cancel = null;
      void this.check();
    });
  }

  async #run() {
    this.#set({ status: 'checking' });
    let answer: { status: number; body: unknown } | null;
    try {
      answer = await this.#deps.ask();
    } catch {
      answer = null;
    }
    const checkedAt = this.#deps.now();
    let next: Omit<UpdateState, 'server'> | null = null;
    if (answer?.status === 404) {
      // No release yet.
      next = { status: 'upToDate', version: null, checkedAt };
    } else if (answer?.status === 200) {
      const version = offeredVersion(answer.body);
      if (version !== null) {
        next = isNewer(version, this.#deps.installed)
          ? { status: 'available', version, checkedAt }
          : { status: 'upToDate', version: null, checkedAt };
      }
    }
    if (next === null) {
      this.#failures++;
      // A version found earlier stays known; the time is that of the last answer.
      this.#set({ status: this.#state.version ? 'available' : 'failed' });
      if (this.#enabled) this.#schedule(retry(this.#failures));
      return;
    }
    this.#failures = 0;
    this.#set(next);
    if (next.status === 'available' && next.version && !this.#announced.has(next.version)) {
      this.#announced.add(next.version);
      this.#deps.announce(next.version);
    }
    if (this.#enabled) this.#schedule(interval(this.#deps.random()));
  }

  #set(change: Partial<UpdateState>) {
    this.#state = { ...this.#state, ...change };
    this.#deps.onChange(this.#state);
  }
}
