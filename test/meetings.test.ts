import { isMeetingLink, Meetings } from '../src/main/meetings.js';

const link = 'https://meet.example.com/r/abc?t=secret';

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
    meetings.learned(link, new AbortController().signal);
    expect(opened).toEqual([link]);
    // Once: the next answer with the same link (the client asks again) opens nothing more.
    meetings.learned(link, new AbortController().signal);
    expect(opened).toEqual([link]);
  });

  it('without a call or accept just now, only on request', () => {
    const { meetings, opened, later } = setup();
    meetings.expect();
    later(60_001);
    meetings.learned(link, new AbortController().signal);
    expect(opened).toEqual([]);
    expect(meetings.request(link)).toBe(true);
    expect(opened).toEqual([link]);
  });

  it('not after the call or accept has failed', () => {
    const { meetings, opened } = setup();
    meetings.expect();
    meetings.cancel();
    meetings.learned(link, new AbortController().signal);
    expect(opened).toEqual([]);
  });

  it('the window cannot open other addresses', () => {
    const { meetings, opened } = setup();
    expect(meetings.request('https://evil.example.com/')).toBe(false);
    meetings.learned('javascript:alert(1)', new AbortController().signal);
    expect(meetings.request('javascript:alert(1)')).toBe(false);
    expect(opened).toEqual([]);
  });

  it('a link is forgotten when its sign-in ends', () => {
    const { meetings, opened } = setup();
    const lifetime = new AbortController();
    meetings.learned(link, lifetime.signal);
    lifetime.abort();
    expect(meetings.request(link)).toBe(false);
    meetings.expect();
    meetings.learned(link, lifetime.signal);
    expect(opened).toEqual([]);
  });

  it('a new meeting opens only on request, and does not take the place of a call', () => {
    const { meetings, opened } = setup();
    const lifetime = new AbortController().signal;
    const created = 'https://meet.example.com/r/new';
    meetings.expect();
    meetings.created(created, lifetime);
    expect(opened).toEqual([]);
    meetings.learned(link, lifetime);
    expect(opened).toEqual([link]);
    expect(meetings.request(created)).toBe(true);
    expect(meetings.request(link)).toBe(true);
    expect(opened).toEqual([link, created, link]);
  });

  it('the link of an earlier call is forgotten with the next one', () => {
    const { meetings } = setup();
    const lifetime = new AbortController().signal;
    const next = 'https://meet.example.com/r/next';
    meetings.learned(link, lifetime);
    meetings.learned(next, lifetime);
    expect(meetings.request(link)).toBe(false);
    expect(meetings.request(next)).toBe(true);
  });
});
