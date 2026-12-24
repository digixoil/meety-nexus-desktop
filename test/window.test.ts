import { mayUseOwn } from '../src/main/window.js';

vi.mock('electron', () => ({ BrowserWindow: {} }));

const own = 'nexus-app://app/';

describe('the program\'s own pages', () => {
  it.each([
    ['notifications', own, true],
    ['clipboard-sanitized-write', `${own}index.html`, true],
    ['clipboard-read', own, false],
    ['media', own, false],
    ['geolocation', own, false],
    ['clipboard-sanitized-write', 'https://meet.example.com/', false],
    ['clipboard-sanitized-write', 'nexus-app://other/', false],
    ['clipboard-sanitized-write', '', false],
    ['clipboard-sanitized-write', undefined, false],
  ])('%s from %s: %s', (permission, from, expected) => {
    expect(mayUseOwn(permission, from)).toBe(expected);
  });
});
