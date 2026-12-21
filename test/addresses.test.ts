import { isServerOrigin, readInvitationLink, readServerAddress } from '../src/shared/addresses.js';
import { isAppAddress } from '../src/shared/bridge.js';

describe('the address of a server', () => {
  it.each([
    ['nexus.example.com', 'https://nexus.example.com'],
    ['  https://nexus.example.com/  ', 'https://nexus.example.com'],
    ['https://nexus.example.com:8443', 'https://nexus.example.com:8443'],
    ['http://localhost:5080', 'http://localhost:5080'],
    ['http://127.0.0.1:5080', 'http://127.0.0.1:5080'],
    ['http://[::1]:5080', 'http://[::1]:5080'],
  ])('%s is %s', (text, origin) => {
    expect(readServerAddress(text)).toEqual({ origin, code: null });
  });

  it.each([
    '',
    'http://nexus.example.com',
    'ftp://nexus.example.com',
    'javascript:alert(1)',
    'https://user:secret@nexus.example.com',
    'https://nexus.example.com/admin',
    'https://nexus.example.com/?x=1',
    'https://nexus.example.com/#other',
    'https://nexus.example.com/#code=',
    'https://nexus.example.com/#code=a b',
    'https://nexus.example.com/#code=abc',
    `https://nexus.example.com/#code=${'a'.repeat(65)}`,
    `https://${'a'.repeat(2050)}.example.com`,
    'https://',
  ])('%s is refused', (text) => {
    expect(readServerAddress(text)).toBeNull();
  });

  it('an invitation carries its code', () => {
    expect(readServerAddress('https://nexus.example.com/#code=ABCD-EFGH-1234')).toEqual({
      origin: 'https://nexus.example.com',
      code: 'ABCD-EFGH-1234',
    });
  });

  it('an invitation to create an account carries its code too', () => {
    expect(readServerAddress('https://nexus.example.com/#invite=ABCD-EFGH-1234')).toEqual({
      origin: 'https://nexus.example.com',
      code: 'ABCD-EFGH-1234',
    });
    expect(readServerAddress('https://nexus.example.com/#invite=a b')).toBeNull();
  });

  it('a saved origin is checked again', () => {
    expect(isServerOrigin('https://nexus.example.com')).toBe(true);
    expect(isServerOrigin('https://nexus.example.com/')).toBe(false);
    expect(isServerOrigin('http://nexus.example.com')).toBe(false);
    expect(isServerOrigin(42)).toBe(false);
  });
});

describe('the own pages', () => {
  it.each([
    ['nexus-app://app/', true],
    ['nexus-app://app/index.html?x#y', true],
    ['nexus-app://other/', false],
    ['nexus-app://user@app/', false],
    ['https://app/', false],
    ['file:///app/index.html', false],
    ['not an address', false],
    [undefined, false],
  ])('%s: %s', (address, own) => {
    expect(isAppAddress(address)).toBe(own);
  });
});

describe('links of the program', () => {
  const invitation = 'https://nexus.example.com/#code=ABCD-EFGH-1234';
  const link = (url: string) => `meety-nexus-desktop://join?url=${encodeURIComponent(url)}`;

  it('carry an invitation', () => {
    expect(readInvitationLink(link(invitation))).toBe(invitation);
    expect(readInvitationLink(link('nexus.example.com/#code=ABCD-EFGH-1234'))).toBe(invitation);
    expect(
      readInvitationLink(`meety-nexus-desktop://join/?url=${encodeURIComponent(invitation)}`),
    ).toBe(invitation);
  });

  it.each([
    ['no code', link('https://nexus.example.com/')],
    ['plain HTTP', link('http://nexus.example.com/#code=ABCD-EFGH-1234')],
    ['another action', `meety-nexus-desktop://open?url=${encodeURIComponent(invitation)}`],
    ['another scheme', `meety-nexus://join?url=${encodeURIComponent(invitation)}`],
    ['user info', `meety-nexus-desktop://x@join?url=${encodeURIComponent(invitation)}`],
    ['a path', `meety-nexus-desktop://join/more?url=${encodeURIComponent(invitation)}`],
    ['more parameters', `${link(invitation)}&next=1`],
    ['a fragment', `${link(invitation)}#x`],
    ['too long', link(`https://nexus.example.com/#code=${'A'.repeat(5000)}`)],
    ['not text', 42],
    ['an argument', '--at-login'],
  ])('refuse %s', (_, text) => {
    expect(readInvitationLink(text)).toBeNull();
  });
});
