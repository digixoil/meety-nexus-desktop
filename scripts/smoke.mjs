// Starts the built program once with a profile folder of its own and lets it check itself
// (src/main/smoke.ts). Against a stand-in for Nexus (scripts/fake-nexus.mjs). Needs a graphical session;
// ci/gates.sh smoke starts Xvfb on Linux without one.
//
// Usage: node scripts/smoke.mjs   (after npm run build)
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { meetingLink, smokeCode, smokeContact, startFakeNexus } from './fake-nexus.mjs';

const electron = createRequire(import.meta.url)('electron');
const profile = mkdtempSync(join(tmpdir(), 'nexus-desktop-smoke-'));
// Another server, for example a local installation of Nexus: NEXUS_DESKTOP_SMOKE_SERVER, _CODE and
// _CONTACT (login:Display Name). Otherwise the stand-in.
const real = process.env.NEXUS_DESKTOP_SMOKE_SERVER;
const nexus = real ? null : await startFakeNexus();
const started = performance.now();
// The stand-in run starts the program with a link that carries the invitation, as the system does.
const link = real
  ? []
  : [`meety-nexus-desktop://join?url=${encodeURIComponent(`${nexus.origin}/#code=${smokeCode}`)}`];
const child = spawn(electron, ['.', ...link], {
  env: {
    ...process.env,
    NEXUS_DESKTOP_SMOKE: '1',
    NEXUS_DESKTOP_PROFILE: profile,
    NEXUS_DESKTOP_SMOKE_SERVER: real ?? nexus.origin,
    NEXUS_DESKTOP_SMOKE_CODE: real ? process.env.NEXUS_DESKTOP_SMOKE_CODE : smokeCode,
    NEXUS_DESKTOP_SMOKE_CONTACT: real ? process.env.NEXUS_DESKTOP_SMOKE_CONTACT : smokeContact,
    NEXUS_DESKTOP_SMOKE_LINK: real ? '' : meetingLink,
    NEXUS_DESKTOP_SMOKE_MEETING: real ? '' : `${nexus.origin}/meeting`,
    NEXUS_DESKTOP_SMOKE_INVITED: real ? '0' : '1',
    NEXUS_DESKTOP_SMOKE_UPDATES: real ? '' : `${nexus.origin}/releases/latest`,
    NEXUS_DESKTOP_SMOKE_FILES: real ? '0' : '1',
    NEXUS_DESKTOP_SMOKE_AXE: createRequire(import.meta.url).resolve('axe-core/axe.min.js'),
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let output = '';
child.stdout.on('data', (chunk) => {
  output += chunk;
  process.stdout.write(chunk);
});
const timer = setTimeout(() => {
  console.error('smoke: no result within 150 seconds');
  child.kill();
}, 150_000);
child.on('exit', (code) => {
  clearTimeout(timer);
  nexus?.close();
  rmSync(profile, { recursive: true, force: true });
  const passed = code === 0 && output.includes('smoke passed');
  console.log(
    `smoke: ${passed ? 'passed' : 'failed'} in ${Math.round(performance.now() - started)} ms`,
  );
  process.exit(passed ? 0 : 1);
});
