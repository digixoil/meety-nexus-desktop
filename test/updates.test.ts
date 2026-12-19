import { describe, expect, it } from 'vitest';
import type { UpdateState } from '../src/shared/bridge.js';
import { isNewer, offeredVersion, releasePage, Updates } from '../src/main/updates.js';

const hour = 3_600_000;

describe('versions', () => {
  it.each([
    ['0.1.0', '0.1.0-dev', true],
    ['0.1.1', '0.1.0', true],
    ['0.10.0', '0.9.9', true],
    ['1.0.0', '0.99.99', true],
    ['0.1.0', '0.1.0', false],
    ['0.0.9', '0.1.0-dev', false],
    ['0.1.0', '0.2.0', false],
    ['0.2.0-rc.1', '0.1.0', false],
    ['nonsense', '0.1.0', false],
  ])('%s is newer than %s: %s', (offered, installed, newer) => {
    expect(isNewer(offered, installed)).toBe(newer);
  });

  it.each([
    [{ tag_name: 'v1.2.3', draft: false, prerelease: false }, '1.2.3'],
    [{ tag_name: '1.2.3', draft: false, prerelease: false }, '1.2.3'],
    [{ tag_name: 'v1.2.3', draft: true, prerelease: false }, null],
    [{ tag_name: 'v1.2.3', draft: false, prerelease: true }, null],
    [{ tag_name: 'v1.2.3' }, null],
    [{ tag_name: 'v1.2', draft: false, prerelease: false }, null],
    [{ tag_name: 'v01.2.3', draft: false, prerelease: false }, null],
    [{ tag_name: 'v1.2.3-rc.1', draft: false, prerelease: false }, null],
    [{ tag_name: 'v1.2.3/../../x', draft: false, prerelease: false }, null],
    [{ tag_name: 7, draft: false, prerelease: false }, null],
    [null, null],
    ['v1.2.3', null],
  ])('the answer %j offers %s', (answer, version) => {
    expect(offeredVersion(answer)).toBe(version);
  });

  it('builds the release page from the version only', () => {
    expect(releasePage('1.2.3')).toBe(
      'https://github.com/russlank/meety-nexus-desktop/releases/tag/v1.2.3',
    );
  });
});

/** Updates with a clock and timers under the test's control. */
function harness({ supported = true, installed = '0.1.0' } = {}) {
  let now = 1_000_000;
  const timers: { at: number; run: () => void }[] = [];
  const answers: ({ status: number; body: unknown } | null | Error)[] = [];
  const asked: number[] = [];
  const announced: string[] = [];
  const states: UpdateState[] = [];
  let release: (() => void) | null = null;
  let hold = false;
  const updates = new Updates(
    {
      installed,
      ask: async () => {
        asked.push(now);
        if (hold) await new Promise<void>((resolve) => (release = resolve));
        const answer = answers.shift() ?? null;
        if (answer instanceof Error) throw answer;
        return answer;
      },
      now: () => now,
      later: (ms, run) => {
        const timer = { at: now + ms, run };
        timers.push(timer);
        return () => timers.splice(timers.indexOf(timer), 1);
      },
      random: () => 0.5,
      announce: (version) => announced.push(version),
      onChange: (state) => states.push(state),
    },
    supported,
  );
  /** The computer sleeps: the clock goes on, no timer runs. */
  const sleep = (ms: number) => (now += ms);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  /** Moves the clock and runs the timers that fall due. */
  const pass = async (ms: number) => {
    now += ms;
    for (;;) {
      const due = timers.filter((timer) => timer.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      due.run();
      await settle();
    }
    await settle();
  };
  const release_ = (version: string) => ({
    status: 200,
    body: { tag_name: `v${version}`, draft: false, prerelease: false },
  });
  return {
    updates,
    answers,
    asked,
    announced,
    states,
    timers,
    pass,
    sleep,
    settle,
    offer: release_,
    hold: (on: boolean) => (hold = on),
    release: () => release?.(),
  };
}

describe('Updates', () => {
  it('does nothing in a development build', async () => {
    const { updates, asked, timers } = harness({ supported: false });
    updates.enable(true);
    await updates.check();
    expect(updates.state.status).toBe('unsupported');
    expect(asked).toEqual([]);
    expect(timers).toEqual([]);
  });

  it('looks soon after the start, then about every 8 hours, and tells once', async () => {
    const { updates, answers, asked, announced, pass, offer } = harness();
    answers.push(offer('0.2.0'), offer('0.2.0'));
    updates.enable(true);
    expect(updates.state.status).toBe('idle');

    await pass(4_000);
    expect(asked).toHaveLength(0);
    await pass(12_000); // Within 15 s of the start.
    expect(asked).toHaveLength(1);
    expect(updates.state).toMatchObject({ status: 'available', version: '0.2.0' });
    expect(announced).toEqual(['0.2.0']);

    await pass(7.9 * hour);
    expect(asked).toHaveLength(1);
    await pass(0.2 * hour);
    expect(asked).toHaveLength(2);
    expect(announced).toEqual(['0.2.0']);
  });

  it('says up to date for the same or a lower version, and for no release at all', async () => {
    const { updates, answers, announced, offer } = harness({ installed: '0.2.0' });
    for (const answer of [offer('0.2.0'), offer('0.1.9'), { status: 404, body: null }]) {
      answers.push(answer);
      await updates.check();
      expect(updates.state).toMatchObject({ status: 'upToDate', version: null });
    }
    expect(announced).toEqual([]);
  });

  it('tries again after a failure, later each time, and keeps a version found before', async () => {
    const { updates, answers, asked, pass, offer } = harness();
    answers.push(offer('0.3.0'), null, new Error('offline'), {
      status: 200,
      body: { tag_name: 'x' },
    });
    updates.enable(true);
    await pass(60_000);
    expect(updates.state).toMatchObject({ status: 'available', version: '0.3.0' });
    const found = updates.state.checkedAt;

    await pass(9 * hour);
    expect(updates.state).toMatchObject({
      status: 'available',
      version: '0.3.0',
      checkedAt: found,
    });
    const first = asked.length;
    await pass(29 * 60_000);
    expect(asked).toHaveLength(first);
    await pass(60_000);
    expect(asked).toHaveLength(first + 1);
    await pass(59 * 60_000);
    expect(asked).toHaveLength(first + 1);
    await pass(60_000);
    expect(asked).toHaveLength(first + 2);
  });

  it('fails visibly when nothing was found before', async () => {
    const { updates, answers } = harness();
    answers.push({ status: 500, body: null });
    await updates.check();
    expect(updates.state).toMatchObject({ status: 'failed', version: null, checkedAt: null });
  });

  it('asks once while a check runs', async () => {
    const { updates, answers, asked, hold, release, settle, offer } = harness();
    answers.push(offer('0.2.0'));
    hold(true);
    const first = updates.check();
    const second = updates.check();
    await settle();
    expect(asked).toHaveLength(1);
    expect(updates.state.status).toBe('checking');
    release();
    await Promise.all([first, second]);
    expect(updates.state.status).toBe('available');
  });

  it('stops when turned off; a check on request still works', async () => {
    const { updates, answers, asked, timers, pass, offer } = harness();
    updates.enable(true);
    expect(timers).toHaveLength(1);
    updates.enable(false);
    expect(timers).toHaveLength(0);
    await pass(10 * hour);
    expect(asked).toHaveLength(0);
    answers.push(offer('0.2.0'));
    await updates.check();
    expect(updates.state.status).toBe('available');
    expect(timers).toHaveLength(0);
  });

  it('after sleep, checks at once only when a check fell due', async () => {
    const { updates, answers, asked, pass, sleep, offer } = harness();
    answers.push(offer('0.1.0'), offer('0.1.0'));
    updates.enable(true);
    await pass(60_000);
    expect(asked).toHaveLength(1);

    sleep(hour);
    updates.wake();
    await pass(0);
    expect(asked).toHaveLength(1);

    sleep(8 * hour);
    updates.wake();
    await pass(0);
    expect(asked).toHaveLength(2);
  });
});
