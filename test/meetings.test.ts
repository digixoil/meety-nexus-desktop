import { isMeetingLink, Meetings } from '../src/main/meetings.js';

const link = 'https://meet.example.com/r/abc?t=secret';
const call = '11111111-1111-4111-8111-111111111111';

function setup() {
  const opened: string[] = [];
  let now = 1_000;
  const meetings = new Meetings(
    (address) => opened.push(address),
    () => now,
    60_000,
  );
  return { meetings, opened, later: (ms: number) => (now += ms) };
}

describe('meetings', () => {
  it.each([
    [link, true],
    ['http://localhost:5173/r/abc', true],
    ['http://meet.example.com/r/abc', false],
    ['https://user:pw@meet.example.com/', false],
    ['javascript:alert(1)', false],
    ['file:///etc/passwd', false],
    ['nexus-app://app/', false],
    ['https://meet.example.com/a b', false],
    [`https://meet.example.com/${'a'.repeat(2048)}`, false],
    [42, false],
  ])('%s is a meeting link: %s', (value, expected) => {
    expect(isMeetingLink(value)).toBe(expected);
  });

  it('opens by itself after a call or accept on this device', () => {
    const { meetings, opened } = setup();
    meetings.expect();
    meetings.learned(link, new AbortController().signal, call);
    expect(opened).toEqual([link]);
    // Once: the next answer with the same link (the client asks again) opens nothing more.
    meetings.learned(link, new AbortController().signal, call);
    expect(opened).toEqual([link]);
  });

  it('without a call or accept just now, only on request', () => {
    const { meetings, opened, later } = setup();
    meetings.expect();
    later(60_001);
    meetings.learned(link, new AbortController().signal, call);
    expect(opened).toEqual([]);
    expect(meetings.request(link)).toBe(true);
    expect(opened).toEqual([link]);
  });

  it('not after the call or accept has failed', () => {
    const { meetings, opened } = setup();
    meetings.expect();
    meetings.cancel();
    meetings.learned(link, new AbortController().signal, call);
    expect(opened).toEqual([]);
  });

  it('the window cannot open other addresses', () => {
    const { meetings, opened } = setup();
    expect(meetings.request('https://evil.example.com/')).toBe(false);
    meetings.learned('javascript:alert(1)', new AbortController().signal, call);
    expect(meetings.request('javascript:alert(1)')).toBe(false);
    expect(opened).toEqual([]);
  });

  it('a link is forgotten when its sign-in ends', () => {
    const { meetings, opened } = setup();
    const lifetime = new AbortController();
    meetings.learned(link, lifetime.signal, call);
    lifetime.abort();
    expect(meetings.request(link)).toBe(false);
    meetings.expect();
    meetings.learned(link, lifetime.signal, call);
    expect(opened).toEqual([]);
  });

  it('a new meeting opens only on request, and does not take the place of a call', () => {
    const { meetings, opened } = setup();
    const lifetime = new AbortController().signal;
    const created = 'https://meet.example.com/r/new';
    meetings.expect();
    meetings.created(created, lifetime);
    expect(opened).toEqual([]);
    meetings.learned(link, lifetime, call);
    expect(opened).toEqual([link]);
    expect(meetings.request(created)).toBe(true);
    expect(meetings.request(link)).toBe(true);
    expect(opened).toEqual([link, created, link]);
  });

  it('the link of an earlier call is forgotten with the next one', () => {
    const { meetings } = setup();
    const lifetime = new AbortController().signal;
    const next = 'https://meet.example.com/r/next';
    meetings.learned(link, lifetime, call);
    meetings.learned(next, lifetime, call);
    expect(meetings.request(link)).toBe(false);
    expect(meetings.request(next)).toBe(true);
  });

  it('a meeting opens as the meeting of its call; another call being ready forgets it', () => {
    const calls: (string | null)[] = [];
    const kept: (string | null)[] = [];
    const meetings = new Meetings((_link, of) => calls.push(of), undefined, undefined, {
      keepOnly: (ready) => kept.push(ready),
      departure: () => 'closeOrReturn',
    });
    const lifetime = new AbortController().signal;
    meetings.learned(link, lifetime, call);
    meetings.created('https://meet.example.com/r/new', lifetime);
    expect(meetings.request(link)).toBe(true);
    expect(meetings.request('https://meet.example.com/r/new')).toBe(true);
    expect(calls).toEqual([call, null]);
    expect(meetings.departure).toBe('closeOrReturn');

    meetings.current(call, 1, lifetime);
    expect(meetings.request(link)).toBe(true);
    meetings.current(null, 2, lifetime);
    expect(kept).toEqual([call, null]);
    expect(meetings.request(link)).toBe(false);
  });

  it('follows only newer answers within a sign-in: a late older one closes and opens nothing', () => {
    const kept: (string | null)[] = [];
    const opened: (string | null)[] = [];
    const meetings = new Meetings((_link, of) => opened.push(of), undefined, undefined, {
      keepOnly: (ready) => kept.push(ready),
    });
    const lifetime = new AbortController().signal;
    meetings.current(call, 4, lifetime); // Ready.
    meetings.current(null, 3, lifetime); // Late: still provisioning at 3.
    expect(kept).toEqual([call]);
    meetings.current(call, 4, lifetime); // The same again changes nothing new.
    meetings.current(null, 5, lifetime); // A real end.
    expect(kept).toEqual([call, call, null]);

    // A late join of the call that has ended: no link, nothing opens.
    meetings.expect();
    meetings.learned(link, lifetime, call);
    expect(opened).toEqual([]);
    expect(meetings.request(link)).toBe(false);

    // A new sign-in begins again, whatever revision it starts with.
    const next = new AbortController().signal;
    meetings.current('other', 1, next);
    expect(kept).toEqual([call, call, null, 'other']);
  });

  it('a join answered before any answer about the ready call opens as before', () => {
    const opened: (string | null)[] = [];
    const meetings = new Meetings((_link, of) => opened.push(of));
    const lifetime = new AbortController().signal;
    meetings.expect();
    meetings.learned(link, lifetime, call);
    expect(opened).toEqual([call]);
  });
});
