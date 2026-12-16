import { isFrom, mayUse } from '../src/main/meeting-window.js';

vi.mock('electron', () => ({ BrowserWindow: {}, session: {} }));

const meeting = 'https://meet.example.com';

describe('the page of a meeting', () => {
  it.each([
    ['media', `${meeting}/conference/abc`, true],
    ['display-capture', meeting, true],
    ['screen-wake-lock', `${meeting}/`, true],
    ['geolocation', `${meeting}/`, false],
    ['notifications', `${meeting}/`, false],
    ['media', 'https://other.example.com/', false],
    ['media', 'https://meet.example.com.evil.test/', false],
    ['media', 'http://meet.example.com/', false],
    ['media', 'about:blank', false],
    ['media', '', false],
    ['media', undefined, false],
  ])('%s from %s: %s', (permission, from, expected) => {
    expect(mayUse(permission, from, meeting)).toBe(expected);
  });

  it('has nothing without an open meeting', () => {
    expect(mayUse('media', 'null', null)).toBe(false);
    expect(isFrom('about:blank', null)).toBe(false);
  });
});
