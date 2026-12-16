// Checks a packaged program (the unpacked folder that electron-builder makes next to the installer):
// what the archive holds, its identity, the fuses, and that the program starts and keeps running
// with an empty profile. The smoke mode is off in packaged builds, so this start is a real one.
//
// Usage: node scripts/check-package.mjs release/linux-unpacked | release/win-unpacked
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFile, listPackage } from '@electron/asar';
import { FuseState, FuseV1Options, getCurrentFuseWire } from '@electron/fuses';

const folder = process.argv[2];
if (!folder || !existsSync(folder)) {
  console.error('usage: node scripts/check-package.mjs <unpacked folder>');
  process.exit(2);
}
const windows = process.platform === 'win32';
const executable = join(folder, windows ? 'meety-nexus-desktop.exe' : 'meety-nexus-desktop');
const archive = join(folder, 'resources', 'app.asar');
const expected = JSON.parse(readFileSync('package.json', 'utf8'));
const problems = [];
const fail = (problem) => problems.push(problem);

// What the archive holds: the built program, its icon and its licence texts, nothing else.
const allowed = [
  /^build\/(main|preload|renderer|shared)(\/|$)/u,
  /^build$/u,
  /^assets$/u,
  /^assets\/icon\.png$/u,
  /^(LICENSE|NOTICE\.md|package\.json)$/u,
];
// The archive lists its paths with the separator of the platform (Windows: "\build\main\…"). The
// rules compare "build/main/…"; reading a file back needs the path as listed.
const listed = new Map(
  listPackage(archive, { isPack: false }).map((entry) => {
    const path = entry.replace(/^[\\/]/u, '');
    return [path.replaceAll('\\', '/'), path];
  }),
);
const entries = [...listed.keys()];
for (const entry of entries) {
  if (!allowed.some((rule) => rule.test(entry))) fail(`unexpected file in the archive: ${entry}`);
  if (entry.endsWith('.map')) fail(`source map in the archive: ${entry}`);
}
for (const needed of [
  'build/main/index.js',
  'build/preload/index.cjs',
  'build/preload/picker.cjs',
  'build/renderer/picker.html',
  'build/renderer/index.html',
  'assets/icon.png',
  'LICENSE',
  'NOTICE.md',
]) {
  if (!entries.includes(needed)) fail(`missing in the archive: ${needed}`);
}

// Identity.
const packaged = JSON.parse(extractFile(archive, 'package.json').toString('utf8'));
for (const field of ['name', 'productName', 'version', 'main']) {
  if (packaged[field] !== expected[field])
    fail(`package.json ${field}: ${packaged[field]} instead of ${expected[field]}`);
}

// Nothing of the private project: no tracking identifiers in the shipped text files.
const tracking = /\b(?:MTY|NXS|ADR|REQ|NUI|DEV)-\d{3,4}\b|\.project\b/u;
for (const entry of entries.filter(
  (name) => /\.(js|cjs|html|css|json|md)$/u.test(name) || name === 'LICENSE',
)) {
  const text = extractFile(archive, listed.get(entry)).toString('utf8');
  const found = tracking.exec(text);
  if (found) fail(`${entry} contains "${found[0]}"`);
}

// Fuses: no Node through the program, only its own archive, checked where Electron supports it.
const wanted = {
  [FuseV1Options.RunAsNode]: false,
  [FuseV1Options.EnableCookieEncryption]: true,
  [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false,
  [FuseV1Options.EnableNodeCliInspectArguments]: false,
  [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true,
  [FuseV1Options.OnlyLoadAppFromAsar]: true,
  [FuseV1Options.GrantFileProtocolExtraPrivileges]: false,
};
const wire = await getCurrentFuseWire(executable);
for (const [option, on] of Object.entries(wanted)) {
  if (wire[option] !== (on ? FuseState.ENABLE : FuseState.DISABLE)) {
    fail(`fuse ${FuseV1Options[option]} is not ${on ? 'on' : 'off'}`);
  }
}

// Start: an empty profile, then it must still run after some seconds. Linux: a profile folder of
// its own. Windows: Electron asks the system for the profile folder and ignores APPDATA, so the
// real one of this user is used; it must not exist yet (CI machines), and it is removed again.
const profile = windows ? undefined : mkdtempSync(join(tmpdir(), 'nexus-desktop-package-'));
const userData = windows
  ? join(process.env.APPDATA ?? '', expected.productName)
  : join(profile, expected.productName);
if (windows && existsSync(userData)) {
  fail(`a profile exists already at ${userData}; the start needs a computer without one`);
} else {
  const env = windows ? process.env : { ...process.env, XDG_CONFIG_HOME: profile };
  const started = spawn(executable, [], { env, stdio: 'ignore' });
  let exited = null;
  started.on('exit', (code, signal) => (exited = { code, signal }));
  started.on('error', (error) => (exited = { error: error.code ?? error.message }));
  await new Promise((resolve) => setTimeout(resolve, 10_000));
  if (exited) fail(`the program ended after start: ${JSON.stringify(exited)}`);
  else if (!existsSync(userData)) fail(`the program made no profile at ${userData}`);
  if (!exited) {
    if (windows)
      spawnSync('taskkill', ['/pid', String(started.pid), '/t', '/f'], { timeout: 60_000 });
    else started.kill();
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  rmSync(windows ? userData : profile, {
    recursive: true,
    force: true,
    maxRetries: 5,
    retryDelay: 500,
  });
}

if (problems.length > 0) {
  console.error(`package check failed:\n- ${problems.join('\n- ')}`);
  // In GitHub Actions also as annotations, which can be read without the log.
  if (process.env.GITHUB_ACTIONS) {
    for (const problem of problems) console.log(`::error title=package check::${problem}`);
  }
  process.exit(1);
}
console.log(
  `package check passed: ${entries.length} entries, fuses as wanted, started with an empty profile`,
);
