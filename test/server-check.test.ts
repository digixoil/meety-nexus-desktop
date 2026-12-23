import type { Discovery } from '@meety-labs/nexus-client/core';
import { judge, refusal, updatePage } from '../src/main/server-check.js';

const document = (
  desktop?: Discovery['clients']['desktop'],
  api = { contract: '0.5', oldest: '0.5' },
): Discovery => ({
  format: 1,
  product: 'meety-nexus',
  server: { version: '0.5.0' },
  apis: { client: { base: '/api/v1', ...api } },
  clients: { web: { url: 'https://nexus.example.com/' }, ...(desktop ? { desktop } : {}) },
  links: {},
});

describe('what the server says about this version', () => {
  it('needs, recommends or accepts it, and a development build counts as its release', () => {
    const release = { minimum: '0.2.0', recommended: '0.2.3', downloads: [] };
    expect(judge(document(release), '0.1.9')).toEqual({
      verdict: 'update',
      version: '0.2.0',
      releases: null,
    });
    expect(judge(document(release), '0.2.0-dev')).toEqual({
      verdict: 'notice',
      version: '0.2.3',
      releases: null,
    });
    expect(judge(document(release), '0.2.3').verdict).toBe('fits');
    expect(judge(document(), '0.2.0').verdict).toBe('fits');
  });

  it('knows servers that are older, with or without the document', () => {
    expect(judge('absent', '0.2.0').verdict).toBe('older');
    expect(judge(document(undefined, { contract: '0.4', oldest: '0.4' }), '0.2.0').verdict).toBe(
      'older',
    );
    expect(judge(document(undefined, { contract: '0.7', oldest: '0.6' }), '0.2.0')).toEqual({
      verdict: 'update',
      version: null,
      releases: null,
    });
  });

  it('opens only an https page of the server, else the official one, and names its host', () => {
    const own = judge(
      document({ minimum: '0.3.0', releases: 'https://mirror.example.com/desktop', downloads: [] }),
      '0.2.0',
    );
    expect(updatePage(own)).toBe('https://mirror.example.com/desktop');
    expect(refusal(own)).toBe(
      'This server needs Meety Nexus Desktop 0.3.0 or newer. Get it from mirror.example.com.',
    );
    const plain = judge(
      document({ minimum: '0.3.0', releases: 'http://mirror.example.com/desktop', downloads: [] }),
      '0.2.0',
    );
    expect(updatePage(plain)).toBe('https://github.com/russlank/meety-nexus-desktop/releases');
    expect(refusal(judge(document(), '0.2.0'))).toBeNull();
  });
});
