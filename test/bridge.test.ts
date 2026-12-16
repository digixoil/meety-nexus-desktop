import { readFileSync } from 'node:fs';
import { channels } from '../src/shared/bridge.js';
import { pickerChannels } from '../src/shared/picker.js';

describe('the bridge', () => {
  it.each([
    ['index.cts', channels],
    ['picker.cts', pickerChannels],
  ])('%s uses the same channels as the main process', (script, expected) => {
    // A sandboxed preload script cannot import the shared modules, so it repeats the names.
    const preload = readFileSync(new URL(`../src/preload/${script}`, import.meta.url), 'utf8');
    const block = /const channels = \{([^}]*)\}/.exec(preload)?.[1] ?? '';
    const repeated = Object.fromEntries(
      [...block.matchAll(/(\w+): '([^']+)'/g)].map(([, key, value]) => [key, value]),
    );
    expect(repeated).toEqual(expected);
  });
});
