// Takes the pictures of the documentation from the packaged program, against a stand-in for Nexus with
// drawn people. Through the debugging port of Chromium, so nothing has to be installed for it.
//
// Usage: node scripts/pictures.mjs <program> <folder>   (ci/gates.sh pictures does all of it)
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { smokeCode, startFakeNexus } from './fake-nexus.mjs';

const [program, folder] = process.argv.slice(2);
if (!program || !folder) {
  console.error('usage: node scripts/pictures.mjs <program> <folder>');
  process.exit(2);
}
const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8'));
const version = /\/v([^/]+)\//.exec(dependencies['@meety-labs/nexus-client'])[1];

const named = (loginName, displayName, picture) => ({
  id: randomUUID(),
  loginName,
  displayName,
  picture,
});
const alice = named('alice', 'Alice Berg', 'a1');
const bob = named('bob', 'Bob Lindqvist', 'b1');
const carla = named('carla', 'Carla Rossi', 'c1');
const david = named('david', 'David Kim', null);
const looks = [
  [alice, ['#d9efe6', '#0f766e', '#e7b48f', '#3a2417']],
  [bob, ['#cfe3f5', '#2f5d8a', '#f1c7a5', '#8a5a2b']],
  [carla, ['#f3d9c4', '#b4532a', '#c98d62', '#2b1d16']],
];
const call = ({ id, displayName, picture }, hours, rest) => ({
  id: randomUUID(),
  type: 'video',
  role: 'recipient',
  state: 'ended',
  missed: false,
  new: false,
  startedAt: new Date(Date.now() - hours * 3_600_000).toISOString(),
  otherUser: { id, displayName, picture },
  canCall: true,
  failure: null,
  endReason: 'hungUp',
  ...rest,
});
const missed = { type: 'audio', state: 'missed', missed: true, new: true, endReason: null };
const answers = {
  'GET /sign-in': { byEmail: true },
  'GET /account': {
    user: alice,
    email: 'alice@example.com',
    emailToConfirm: null,
    showsPresence: true,
    features: { email: true, gravatar: true, presence: true, meetings: true },
  },
  'GET /presence': { users: [bob.id] },
  'GET /directory': { users: [bob, carla, david].map((user) => ({ ...user, canCall: true })) },
  'GET /calls': {
    revision: 1,
    calls: [call(bob, 1, { role: 'caller' }), call(david, 2, missed), call(carla, 3)],
    more: false,
    newMissed: 1,
  },
};
const nexus = await startFakeNexus({ person: alice, version, answers });

// A home of its own: nothing of the person who runs it is read or changed. Like an AppImage, the
// program then offers to start at login.
const home = mkdtempSync(join(tmpdir(), 'nexus-desktop-pictures-'));
const child = spawn(resolve(program), ['--remote-debugging-port=9333', '--lang=en-GB'], {
  env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, APPIMAGE: join(home, 'program') },
  stdio: 'ignore',
});

/** Runs until it gives something, or fails after 20 seconds. */
async function until(what, get) {
  for (const end = Date.now() + 20_000; Date.now() < end; await wait(100)) {
    const found = await Promise.resolve()
      .then(get)
      .catch(() => null);
    if (found) return found;
  }
  throw new Error(`waited in vain: ${what}`);
}

try {
  const page = await until('the window', async () =>
    (await (await fetch('http://127.0.0.1:9333/json')).json()).find(({ type }) => type === 'page'),
  );
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done, failed) => {
    socket.onopen = done;
    socket.onerror = failed;
  });
  let last = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const [done, failed] = waiting.get(id) ?? [];
    waiting.delete(id);
    if (error) failed?.(new Error(error.message));
    else done?.(result);
  };
  const send = (method, params = {}) =>
    new Promise((done, failed) => {
      waiting.set(++last, [done, failed]);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (exceptionDetails)
      throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const size = (height) =>
    send('Emulation.setDeviceMetricsOverride', {
      width: 900,
      height,
      deviceScaleFactor: 1.5,
      mobile: false,
    });
  const take = async (name, clip) => {
    await run(`document.activeElement?.blur();
      Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())]).then(() => true)`);
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 }); // On no button.
    await wait(500);
    const { data } = await send('Page.captureScreenshot', {
      format: 'png',
      ...(clip && { clip: { ...clip, scale: 1 } }),
    });
    writeFileSync(join(folder, `${name}.png`), Buffer.from(data, 'base64'));
    console.log(`ok    ${name}.png`);
  };
  const button = (text) =>
    `[...document.querySelectorAll('button')].find((b) => (b.ariaLabel ?? b.textContent).trim().startsWith(${JSON.stringify(text)}))`;
  const click = (text) =>
    until(text, () => run(`(() => { const b = ${button(text)}; b?.click(); return !!b; })()`));
  const shows = (text) =>
    until(text, () => run(`document.body.innerText.includes(${JSON.stringify(text)})`));
  const type = async (label, text) => {
    await until(label, () =>
      run(`(() => { const l = [...document.querySelectorAll('label')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(label)}));
        l?.control.focus(); l?.control.select(); return !!l; })()`),
    );
    await send('Input.insertText', { text });
  };

  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-color-scheme', value: 'light' }],
  });
  await size(640);
  await shows('Address');
  // Nobody real: drawn here, because this has a canvas.
  for (const [user, colours] of looks) {
    const png = await run(`(() => {
      const [back, shirt, skin, hair] = ${JSON.stringify(colours)};
      const canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 });
      const draw = canvas.getContext('2d');
      draw.scale(4, 4);
      for (const [colour, path] of [
        [back, 'M0 0h64v64H0z'],
        [shirt, 'M8 64c0-14 10-20 24-20s24 6 24 20z'],
        [skin, 'M26 36h12v11a6 6 0 0 1-12 0z'],
        [skin, 'M19 27a13 13 0 0 1 26 0a13 13 0 0 1-26 0z'],
        [hair, 'M18 28c-2-12 5-18 14-18s16 6 14 18c-2-6-6-9-10-9-5 3-12 3-18 9z'],
      ]) { draw.fillStyle = colour; draw.fill(new Path2D(path)); }
      return canvas.toDataURL('image/png').split(',')[1];
    })()`);
    answers[`GET /users/${user.id}/picture/${user.picture}`] = Buffer.from(png, 'base64');
  }

  await type('Address', 'https://nexus.example.com');
  await take('server');
  await type('Address', nexus.origin);
  await click('Continue');
  await type('Code', smokeCode);
  await type('Name of this device', 'Laptop');
  await click('Sign in');
  await shows('@bob · Connected');
  await run(`${button('Bob Lindqvist')}.click()`);
  await shows('Recent calls');
  await take('contacts');

  await click('Settings');
  await size(1500);
  await shows('Keep running when closed');
  const clip = await run(`(() => {
    const { x, y, width, height } = document.querySelector('[aria-labelledby=desktop]').getBoundingClientRect();
    return { x: x - 24, y: y - 12, width: width + 48, height: height + 32 };
  })()`);
  await take('settings', clip);
  socket.close();
} finally {
  child.kill();
  nexus.close();
}
