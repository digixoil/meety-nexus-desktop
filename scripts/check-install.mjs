// Installs version A, starts it, installs version B over it as a person does after "Get it", and
// starts B: the profile must stay, B must run. Windows: the NSIS setups silently for this user,
// then the uninstaller, which must keep the profile. Linux: the AppImage replaced in its folder,
// or the .deb installed with apt (as root through sudo; the program runs as the user), then
// removed, which must keep the profile.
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
import { join, resolve } from 'node:path';
import { extractFile, uncache } from '@electron/asar';

const [installerA, installerB] = process.argv.slice(2);
if (!installerA || !installerB || !existsSync(installerA) || !existsSync(installerB)) {
  console.error('usage: node scripts/check-install.mjs <installer A> <installer B>');
  process.exit(2);
}
const windows = process.platform === 'win32';
const deb = installerA.endsWith('.deb');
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
  else if (windows)
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { timeout: 60_000 });
  else process.kill(-child.pid, 'SIGTERM');
  await sleep(3_000);
  // A process left over makes the next setup wait for it to close.
  if (windows) {
    const listed = spawnSync(
      'tasklist',
      ['/fi', 'imagename eq meety-nexus-desktop.exe', '/fo', 'csv', '/nh'],
      { encoding: 'utf8', timeout: 60_000 },
    ).stdout;
    const left = (listed ?? '').split('\n').filter((line) => line.includes('meety-nexus-desktop'));
    if (left.length > 0)
      fail(`${what} left ${left.length} process(es) running after it was stopped`);
  }
}

/** The choices of the person, written while A was installed; B must read them, not reset them. */
const preferences = '{"version":1,"closeToTray":true,"startAtLogin":false,"checkUpdates":false}';

if (deb) {
  // apt as root; the program never as root (Chromium refuses it with its sandbox).
  const asRoot = (...command) => {
    const full = process.getuid() === 0 ? command : ['sudo', '-n', ...command];
    return spawnSync(full[0], full.slice(1), { stdio: 'inherit' });
  };
  const apt = (...args) =>
    asRoot('env', 'DEBIAN_FRONTEND=noninteractive', 'apt-get', '-y', '-q', ...args).status === 0;
  const version = () =>
    spawnSync('dpkg-query', ['-W', '-f=${Version}', 'meety-nexus-desktop'], { encoding: 'utf8' })
      .stdout;
  // Debian writes a pre-release with "~": the file 0.1.2-dev holds the version 0.1.2~dev.
  const expected = (installer) => /_(.+)_[^_]+\.deb$/u.exec(installer)?.[1].replace('-', '~');
  const program = '/usr/bin/meety-nexus-desktop';
  const entry = '/usr/share/applications/meety-nexus-desktop.desktop';
  const apparmor = existsSync('/sys/kernel/security/apparmor/profiles');
  const root = mkdtempSync(join(tmpdir(), 'nexus-desktop-install-'));
  const config = join(root, 'config');
  const userData = join(config, productName);
  const env = { ...process.env, XDG_CONFIG_HOME: config };
  let profileInstalled = 'not installed';

  if (!apt('install', resolve(installerA))) fail('A could not be installed');
  else {
    if (version() !== expected(installerA)) fail(`installed ${version()} instead of A`);
    if (!existsSync(program)) fail(`no ${program}`);
    const text = existsSync(entry) ? readFileSync(entry, 'utf8') : '';
    if (!text.includes('MimeType=x-scheme-handler/meety-nexus-desktop;'))
      fail('the menu entry does not register the scheme meety-nexus-desktop');
    if (existsSync('/etc/apparmor.d/meety-nexus-desktop')) profileInstalled = 'installed';
    else if (apparmor) fail('AppArmor runs, but the profile of the program is not installed');
    await startAndStop(program, env, 'A');
    if (!existsSync(userData)) fail(`A made no profile at ${userData}`);
    else writeFileSync(join(userData, 'preferences.json'), preferences);

    if (!apt('install', resolve(installerB))) fail('B could not be installed over A');
    else {
      if (version() !== expected(installerB)) fail(`installed ${version()} instead of B`);
      await startAndStop(program, env, 'B');
      if (
        existsSync(userData) &&
        readFileSync(join(userData, 'preferences.json'), 'utf8') !== preferences
      ) {
        fail('the preferences changed with the update');
      }
    }
    if (!apt('remove', 'meety-nexus-desktop')) fail('removing failed');
    if (existsSync(program)) fail('the program is still there after removing');
    if (existsSync('/etc/apparmor.d/meety-nexus-desktop'))
      fail('the AppArmor profile is still there after removing');
    if (!existsSync(join(userData, 'preferences.json'))) fail('removing removed the profile');
  }
  rmSync(root, { recursive: true, force: true });
  const restriction = '/proc/sys/kernel/apparmor_restrict_unprivileged_userns';
  const restricted = existsSync(restriction) ? readFileSync(restriction, 'utf8').trim() : 'none';
  // In GitHub Actions a notice of the run, which can be read without the log.
  const notice = process.env.GITHUB_ACTIONS ? '::notice title=.deb::' : '';
  console.log(
    `${notice}AppArmor ${apparmor ? 'on' : 'off'}, restriction=${restricted}, program's profile ${profileInstalled}`,
  );
} else if (windows) {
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
    // A setup that waits for something (a dialog, a running program) must not hold the check.
    const result = spawnSync(installer, ['/S'], { stdio: 'inherit', timeout: 300_000 });
    if (result.error?.code === 'ETIMEDOUT') fail(`${installer} did not finish within 5 minutes`);
    else if (result.status !== 0) fail(`${installer} ended with ${result.status}`);
    return result.status === 0;
  };
  const expected = (installer) => /-setup-(.+)-(?:x64|arm64)\.exe$/u.exec(installer)?.[1];

  install(installerA);
  let folder = installed();
  if (!folder) fail('A is not installed');
  else {
    if (version(folder) !== expected(installerA)) fail(`installed ${version(folder)} instead of A`);
    await startAndStop(join(folder, 'meety-nexus-desktop.exe'), process.env, 'A');
    if (!existsSync(userData)) fail(`A made no profile at ${userData}`);
    const registered = spawnSync('reg', ['query', 'HKCU\\Software\\Classes\\meety-nexus-desktop'], {
      timeout: 60_000,
    });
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
        const removed = spawnSync(join(folder, uninstaller), ['/S'], {
          stdio: 'inherit',
          timeout: 300_000,
        });
        if (removed.error?.code === 'ETIMEDOUT')
          fail('the uninstaller did not finish within 5 minutes');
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
  // In GitHub Actions also as annotations, which can be read without the log.
  if (process.env.GITHUB_ACTIONS) {
    for (const problem of problems) console.log(`::error title=install check::${problem}`);
  }
  process.exit(1);
}
console.log(
  `install check passed: A installed and started, B installed over it and started, the profile kept${windows || deb ? ', removed, the profile kept' : ''}`,
);
