// Installs version A, starts it, installs version B over it as a person does after "Get it", and
// starts B: the profile must stay, B must run. Windows: the NSIS setups silently for this user,
// then the uninstaller, which must keep the profile. Linux: the AppImage replaced in its folder.
// Uses the real profile folder of the user on Windows: for CI machines and test computers only.
//
// Usage: node scripts/check-install.mjs <installer A> <installer B>
import { spawn, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { extractFile, uncache } from '@electron/asar';

const [installerA, installerB] = process.argv.slice(2);
if (!installerA || !installerB || !existsSync(installerA) || !existsSync(installerB)) {
  console.error('usage: node scripts/check-install.mjs <installer A> <installer B>');
  process.exit(2);
}
const windows = process.platform === 'win32';
const productName = JSON.parse(readFileSync('package.json', 'utf8')).productName;
const problems = [];
const fail = (problem) => problems.push(problem);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Starts the program; after some seconds it must still run. Then it is stopped. */
async function startAndStop(command, env, what) {
  const child = spawn(command, [], { env, stdio: 'ignore', detached: !windows });
  let exited = null;
  child.on('exit', (code, signal) => (exited = { code, signal }));
  child.on('error', (error) => (exited = { error: error.code ?? error.message }));
  await sleep(10_000);
  if (exited) fail(`${what} ended after start: ${JSON.stringify(exited)}`);
  else if (windows) spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
  else process.kill(-child.pid, 'SIGTERM');
  await sleep(3_000);
}

/** The choices of the person, written while A was installed; B must read them, not reset them. */
const preferences = '{"version":1,"closeToTray":true,"startAtLogin":false,"checkUpdates":false}';

if (windows) {
  const programs = join(process.env.LOCALAPPDATA, 'Programs');
  const userData = join(process.env.APPDATA, productName);
  const installed = () =>
    existsSync(programs)
      ? readdirSync(programs)
          .map((name) => join(programs, name))
          .find((folder) => existsSync(join(folder, 'meety-nexus-desktop.exe')))
      : undefined;
  // The asar library keeps the index of an archive by its path; B lies where A lay, so forget it.
  const version = (folder) => {
    const archive = join(folder, 'resources', 'app.asar');
    uncache(archive);
    return JSON.parse(extractFile(archive, 'package.json').toString('utf8')).version;
  };
  const install = (installer) => {
    const result = spawnSync(installer, ['/S'], { stdio: 'inherit' });
    if (result.status !== 0) fail(`${installer} ended with ${result.status}`);
  };
  const expected = (installer) => /-setup-(.+)-x64\.exe$/u.exec(installer)?.[1];

  install(installerA);
  let folder = installed();
  if (!folder) fail('A is not installed');
  else {
    if (version(folder) !== expected(installerA)) fail(`installed ${version(folder)} instead of A`);
    await startAndStop(join(folder, 'meety-nexus-desktop.exe'), process.env, 'A');
    if (!existsSync(userData)) fail(`A made no profile at ${userData}`);
    const registered = spawnSync('reg', ['query', 'HKCU\\Software\\Classes\\meety-nexus-desktop']);
    if (registered.status !== 0) fail('the scheme meety-nexus-desktop is not registered');
    writeFileSync(join(userData, 'preferences.json'), preferences);

    install(installerB);
    folder = installed();
    if (!folder) fail('B is not installed');
    else {
      if (version(folder) !== expected(installerB))
        fail(`installed ${version(folder)} instead of B`);
      await startAndStop(join(folder, 'meety-nexus-desktop.exe'), process.env, 'B');
      if (readFileSync(join(userData, 'preferences.json'), 'utf8') !== preferences) {
        fail('the preferences changed with the update');
      }
      const uninstaller = readdirSync(folder).find((name) => /^Uninstall .*\.exe$/u.test(name));
      if (!uninstaller) fail('no uninstaller');
      else {
        spawnSync(join(folder, uninstaller), ['/S'], { stdio: 'inherit' });
        await sleep(5_000);
        if (existsSync(join(folder, 'meety-nexus-desktop.exe')))
          fail('the program is still there after uninstalling');
        if (!existsSync(join(userData, 'preferences.json')))
          fail('uninstalling removed the profile');
      }
    }
  }
} else {
  // A folder of programs and a profile of their own; the AppImage unpacks itself without FUSE.
  const root = mkdtempSync(join(tmpdir(), 'nexus-desktop-install-'));
  const program = join(root, 'Applications', 'meety-nexus-desktop.AppImage');
  const config = join(root, 'config');
  const userData = join(config, productName);
  const env = {
    ...process.env,
    XDG_CONFIG_HOME: config,
    APPIMAGE_EXTRACT_AND_RUN: '1',
    HOME: homedir(),
  };
  spawnSync('mkdir', ['-p', join(root, 'Applications')]);
  copyFileSync(installerA, program);
  spawnSync('chmod', ['+x', program]);
  await startAndStop(program, env, 'A');
  if (!existsSync(userData)) fail(`A made no profile at ${userData}`);
  else writeFileSync(join(userData, 'preferences.json'), preferences);
  copyFileSync(installerB, program);
  spawnSync('chmod', ['+x', program]);
  await startAndStop(program, env, 'B');
  if (
    existsSync(userData) &&
    readFileSync(join(userData, 'preferences.json'), 'utf8') !== preferences
  ) {
    fail('the preferences changed with the update');
  }
  rmSync(root, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`install check failed:\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log(
  `install check passed: A installed and started, B installed over it and started, the profile kept${windows ? ', uninstalled without the profile' : ''}`,
);
