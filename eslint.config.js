import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// The parts of the program and what each may use (doc/architecture.md). The window has no Node and
// no Electron; the main process has no React; shared code runs in both.
const only = (part, forbidden, message) => ({
  files: [`src/${part}/**`],
  rules: {
    'no-restricted-imports': ['error', { patterns: [{ group: forbidden, message }] }],
  },
});

export default tseslint.config(
  { ignores: ['build', 'release', 'release-a', 'release-b'] },
  {
    files: ['**/*.{ts,tsx,cts}'],
    extends: [js.configs.recommended, ...tseslint.configs.strict],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
  {
    files: ['src/main/**', 'src/preload/**', 'test/**', 'scripts/**', '*.config.*'],
    languageOptions: { globals: globals.node },
  },
  { files: ['src/renderer/**'], languageOptions: { globals: globals.browser } },
  only(
    'renderer',
    ['electron', 'node:*', '../main/*', '../preload/*'],
    'The window reaches the main process only through window.desktop.',
  ),
  // The core of the client has no views: its package checks that it imports nothing else.
  only(
    'main',
    [
      'react*',
      '@meety-labs/ui',
      '@meety-labs/ui/*',
      '@meety-labs/nexus-client/views',
      '@meety-labs/nexus-client/browser',
      '../renderer/*',
    ],
    'The main process has no views.',
  ),
  only('preload', ['../main/*', '../renderer/*', 'node:*'], 'Preload holds the bridge only.'),
  only(
    'shared',
    ['electron', 'node:*', 'react*', '@meety-labs/*', '../main/*', '../renderer/*', '../preload/*'],
    'Shared code runs in the main process and in the window.',
  ),
  {
    // A sandboxed preload script can load nothing else.
    files: ['src/preload/**'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
