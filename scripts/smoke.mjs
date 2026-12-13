// Starts the built program once with a profile folder of its own and lets it check itself
// (src/main/smoke.ts). Needs a graphical session; on Linux CI, run it under xvfb-run.
//
// Usage: node scripts/smoke.mjs   (after npm run build)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const electron = createRequire(import.meta.url)('electron');
const profile = mkdtempSync(join(tmpdir(), 'nexus-desktop-smoke-'));
const started = performance.now();
const child = spawn(electron, ['.'], {
  env: { ...process.env, NEXUS_DESKTOP_SMOKE: '1', NEXUS_DESKTOP_PROFILE: profile },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let output = '';
child.stdout.on('data', (chunk) => {
  output += chunk;
  process.stdout.write(chunk);
});
const timer = setTimeout(() => {
  console.error('smoke: no result within 60 seconds');
  child.kill();
}, 60_000);
child.on('exit', (code) => {
  clearTimeout(timer);
  rmSync(profile, { recursive: true, force: true });
  const passed = code === 0 && output.includes('smoke passed');
  console.log(
    `smoke: ${passed ? 'passed' : 'failed'} in ${Math.round(performance.now() - started)} ms`,
  );
  process.exit(passed ? 0 : 1);
});
