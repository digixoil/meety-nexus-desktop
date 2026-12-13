import { readFileSync } from 'node:fs';
import { channels } from '../src/shared/bridge.js';

describe('the bridge', () => {
  it('the preload script uses the same channels as the main process', () => {
    // The sandboxed preload script cannot import the shared module, so it repeats the names.
    const preload = readFileSync(new URL('../src/preload/index.cts', import.meta.url), 'utf8');
    const block = /const channels = \{([^}]*)\}/.exec(preload)?.[1] ?? '';
    const repeated = Object.fromEntries(
      [...block.matchAll(/(\w+): '([^']+)'/g)].map(([, key, value]) => [key, value]),
    );
    expect(repeated).toEqual(channels);
  });
});
