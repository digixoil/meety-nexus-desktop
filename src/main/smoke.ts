import { readFileSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import type { BrowserWindow } from 'electron';
import { channels } from '../shared/bridge.js';
import { isMeetingLink } from './meetings.js';
import type { MeetingWindow } from './meeting-window.js';
import type { ScreenPicker } from './screen-picker.js';
import { releasePage } from './updates.js';

/** A short check of the running program for the gates. First: the window has started, has no Node
 * and only its bridge, keeps its page policy, reaches the gateway and nothing else. Then, against a
 * stand-in for Nexus (`scripts/fake-nexus.mjs`): choose the server, sign in with a code, call, and
 * the meeting goes to the browser of the system. Only in an unpacked build started with
 * `NEXUS_DESKTOP_SMOKE=1` and a profile folder of its own (`NEXUS_DESKTOP_PROFILE`). */

export function smokeProfile(packaged: boolean) {
  const folder = process.env.NEXUS_DESKTOP_PROFILE;
  return !packaged && process.env.NEXUS_DESKTOP_SMOKE === '1' && folder ? folder : null;
}

/** The server of the smoke, a code for it, whom to call (`login:Display Name`), and the link of
 * the meeting if it is known before (the stand-in's). */
export function smokeServer() {
  const server = process.env.NEXUS_DESKTOP_SMOKE_SERVER;
  const code = process.env.NEXUS_DESKTOP_SMOKE_CODE;
  const [login, name] = (process.env.NEXUS_DESKTOP_SMOKE_CONTACT ?? '').split(':');
  const link = process.env.NEXUS_DESKTOP_SMOKE_LINK || null;
  // Started with a link of the program that carries the invitation.
  const invited = process.env.NEXUS_DESKTOP_SMOKE_INVITED === '1';
  return server && code && login && name ? { server, code, login, name, link, invited } : null;
}

/** A stand-in for the release feed, so that a development build looks for new versions. */
export function smokeUpdates() {
  return process.env.NEXUS_DESKTOP_SMOKE_UPDATES || null;
}

/** The newer version that the stand-in offers. */
const offeredVersion = '99.0.0';

const helpers = `
  const until = async (what, test, ms = 15000) => {
    const deadline = Date.now() + ms;
    for (;;) {
      const found = test();
      if (found) return found;
      if (Date.now() > deadline) {
        const shown = document.body.innerText.replace(/\\s+/g, ' ').slice(0, 200);
        throw new Error('waited in vain: ' + what + ' (shown: ' + shown + ')');
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  const field = (name) =>
    [...document.querySelectorAll('label')]
      .find((label) => label.textContent.trim().startsWith(name))?.control ??
    document.querySelector('input[aria-label="' + name + '"]');
  const fill = (input, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const choose = (select, value) => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  // Rules a machine can check (WCAG 2.2 A and AA), as in the checks of the library; axe is put into
  // the page by the smoke. Also every image must load: axe accepts a broken one with a text.
  // Returns the rules broken, by screen.
  const scan = async (where) => {
    const broken = [];
    for (const image of document.images) {
      await image.decode().catch(() => broken.push(where + ': image ' + image.getAttribute('src')));
    }
    if (!window.axe) return [...broken, 'no axe'];
    const { violations } = await window.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
      // Stricter than WCAG 2.5.3, accepted for the views of Nexus.
      rules: { 'label-content-name-mismatch': { enabled: false } },
    });
    return [...broken, ...violations.map(({ id }) => where + ': ' + id)];
  };
`;

const basics = `(async () => {
  ${helpers}
  const violations = () => Number(document.body.dataset.policyViolations ?? '0');
  await until('ready', () => document.body.dataset.desktopReady).catch(() => null);
  const api = await fetch('/api/v1/me').then((answer) => answer.status, () => 0);
  const before = violations();
  let outside = 'reached';
  try { await fetch('https://example.invalid/'); } catch {
    // Blocked by the page policy, not by the network: the policy reports it.
    outside = await until('the report', () => violations() > before, 3000).then(
      () => document.body.dataset.policyViolation === 'connect-src https' ? 'blocked' : 'other',
      () => 'failed without report',
    );
  }
  return {
    ready: document.body.dataset.desktopReady === 'yes',
    title: document.title,
    node: typeof require + ' ' + typeof process,
    bridge: Object.keys(window.desktop ?? {}).sort().join(','),
    violations: before,
    api,
    outside,
  };
})()`;

const flow = ({
  server,
  code,
  login,
  name,
  invited,
}: Omit<SmokeFixture, 'link' | 'opened'>) => `(async () => {
  ${helpers}
  const violations = () => Number(document.body.dataset.policyViolations ?? '0');
  const before = violations();
  const invited = ${JSON.stringify(invited)};
  let address = await until('server form', () => field('Address'));
  const a11y = await scan('server');
  // An invitation fills both forms; nothing goes on until the person does.
  const filled = !invited || await until('the invitation',
    () => address.value === ${JSON.stringify(`${server}/#code=${code}`)}, 5000).catch(() => false);
  // First a wrong address, where nothing answers: the way back to choosing must be there.
  const typed = address.value;
  fill(address, 'http://127.0.0.1:9');
  address.form.requestSubmit();
  const other = await until('the way back', () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Other server'));
  a11y.push(...(await scan('sign-in with the server bar')));
  other.click();
  address = await until('server form again', () => field('Address'));
  fill(address, invited ? typed : ${JSON.stringify(server)});
  address.form.requestSubmit();
  const codeField = await until('sign-in form', () => field('Code'));
  const offered = !invited || await until('the code',
    () => codeField.value === ${JSON.stringify(code)}, 5000).catch(() => false);
  if (!invited) fill(codeField, ${JSON.stringify(code)});
  codeField.form.requestSubmit();
  fill(await until('the search', () => field('Find people')), ${JSON.stringify(login)});
  const call = await until('somebody to call', () => {
    const button = document.querySelector(${JSON.stringify(`[aria-label="Audio call to ${name}"]`)});
    return button && !button.disabled ? button : null;
  });
  call.click();
  // A real server waits for the other device to accept, and for the meeting.
  await until('the meeting link', () =>
    [...document.querySelectorAll('a')].find((a) => a.textContent.includes('Open meeting')), 90000);
  // A report for a problem names the state, never the code or the meeting.
  const report = await window.desktop.diagnostics();
  const link = document.querySelector('a[target="_blank"]')?.href ?? '';
  const clean = report.includes('Signed in: yes') && !report.includes(${JSON.stringify(code)}) &&
    link !== '' && !report.includes(link);
  // The version of the server: in the report, and below in the settings.
  const serverVersion = report.match(/^Meety Nexus: (\\d\\S*)$/m)?.[1] ?? null;
  // Into the tray: the main process closes the window next.
  const tray = (await window.desktop.setPreferences({ closeToTray: true })).closeToTray;
  // The settings, with those of the program, in both themes.
  [...document.querySelectorAll('button, a')]
    .find((item) => item.textContent.trim() === 'Settings' || item.getAttribute('aria-label') === 'Settings')
    ?.click();
  await until('the settings of the program', () => document.getElementById('desktop'));
  const versionShown = serverVersion !== null && await until('the version of the server',
    () => document.body.textContent.includes(serverVersion), 5000).catch(() => false);
  for (const theme of ['light', 'dark']) {
    choose(field('Theme'), theme);
    await new Promise((resolve) => setTimeout(resolve, 200));
    a11y.push(...(await scan('settings, ' + theme)));
  }
  return {
    violations: violations() - before,
    clean,
    versionShown: Boolean(versionShown),
    tray,
    invitation: Boolean(filled && offered),
    a11y,
  };
})()`;

export interface SmokeFixture {
  server: string;
  code: string;
  login: string;
  name: string;
  /** `null`: any meeting link will do. */
  link: string | null;
  invited: boolean;
  /** What the program has handed to the browser of the system. */
  opened: () => readonly string[];
  /** Event streams open in the gateway. */
  streams: () => number;
  /** Newer versions that the program has told about. */
  announced: () => readonly string[];
  /** Paths of the files that the program has saved. */
  downloaded: () => readonly string[];
  /** Windows that show a file of a conversation. */
  fileWindows: () => number;
}

export async function runSmoke(
  window: BrowserWindow,
  fixture: SmokeFixture | null,
  { show, ...meeting }: { show: () => void } & MeetingParts,
) {
  const result = (await window.webContents.executeJavaScript(basics)) as Record<string, unknown>;
  let passed =
    result.ready === true &&
    result.node === 'undefined undefined' &&
    result.bridge ===
      'cancelMeeting,checkUpdates,diagnostics,expectMeeting,forgetServer,onInvitation,onUpdates,onWake,openUpdate,selectServer,setPreferences,showWindow,state' &&
    result.violations === 0 &&
    result.api === 400 &&
    result.outside === 'blocked';
  if (passed && fixture) {
    try {
      // axe for the checks of accessibility; outside the page policy, like developer tools.
      const axe = process.env.NEXUS_DESKTOP_SMOKE_AXE;
      if (axe) await window.webContents.executeJavaScript(readFileSync(axe, 'utf8'));
      const steps = (await window.webContents.executeJavaScript(flow(fixture))) as {
        violations: number;
        clean: boolean;
        versionShown: boolean;
        tray: boolean;
        invitation: boolean;
        a11y: string[];
      };
      // The meeting has opened by itself after the call, once, and nothing else has.
      const opened = [...fixture.opened()];
      // Closed with the tray chosen: hidden, not gone; "Show" brings it back.
      window.close();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const hidden = !window.isDestroyed() && !window.isVisible();
      show();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const shown = !window.isDestroyed() && window.isVisible();
      const right = fixture.link ? opened[0] === fixture.link : isMeetingLink(opened[0]);
      result.flow = { ...steps, opened: opened.length, rightLink: right, hidden, shown };
      const soak = await soakCycles(window, show, fixture.streams);
      result.soak = soak;
      const files =
        process.env.NEXUS_DESKTOP_SMOKE_FILES === '1' ? await filesCheck(window, fixture) : null;
      result.files = files;
      const update = smokeUpdates() ? await updateCheck(window, fixture) : null;
      result.update = update;
      const page = process.env.NEXUS_DESKTOP_SMOKE_MEETING;
      const own = page ? await meetingCheck(page, window, fixture, meeting) : null;
      result.meeting = own;
      passed =
        steps.violations === 0 &&
        steps.clean &&
        steps.versionShown &&
        steps.tray &&
        steps.invitation &&
        hidden &&
        shown &&
        steps.a11y.length === 0 &&
        soak.streams === 1 &&
        opened.length === 1 &&
        right &&
        (files === null || files.passed) &&
        (update === null || update.passed) &&
        (own === null || own.passed);
    } catch (error) {
      result.flow = String(error);
      passed = false;
    }
  }
  console.log(`smoke ${passed ? 'passed' : 'FAILED'} ${JSON.stringify(result)}`);
  return passed ? 0 : 1;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Hidden and shown, and woken up, many times: each wake opens a new event stream. Afterwards one
 * stream remains. The growth of the page's heap is reported, not judged: it has no fixed bound. */
async function soakCycles(window: BrowserWindow, show: () => void, streams: () => number) {
  const heap = () =>
    window.webContents.executeJavaScript(
      'performance.memory ? performance.memory.usedJSHeapSize : 0',
    ) as Promise<number>;
  const cycles = 30;
  const before = await heap();
  const started = performance.now();
  for (let cycle = 0; cycle < cycles; cycle++) {
    window.hide();
    show();
    window.webContents.send(channels.wake);
    await sleep(100);
  }
  // Until the client has settled on one stream again, at most 15 seconds.
  for (let waited = 0; waited < 15_000 && streams() !== 1; waited += 100) await sleep(100);
  const after = await heap();
  return {
    cycles,
    streams: streams(),
    seconds: Math.round((performance.now() - started) / 100) / 10,
    heapGrowthKiB: Math.round((after - before) / 1024),
  };
}

/** A conversation of the stand-in, which takes files for any. */
const smokeConversation = '5d0c7a52-9f1e-4b8e-a3c4-2b7e9d1f6a80';

/** Files of conversations through the gateway, in the window as the client sends and shows them: a
 * picture goes up with its type and all its bytes, is shown, comes in part as a player asks for
 * it, is downloaded into the downloads folder, and opens in a window of its own. */
async function filesCheck(window: BrowserWindow, fixture: SmokeFixture) {
  const page = (await window.webContents.executeJavaScript(`(async () => {
    const base = '/api/v1/conversations/${smokeConversation}/attachments';
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const png = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    const up = await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', base + '?name=' + encodeURIComponent('dot.png'));
      xhr.setRequestHeader('Content-Type', 'image/png');
      xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText });
      xhr.onerror = () => resolve({ status: 0, text: '' });
      xhr.send(png);
    });
    let file = {};
    try { file = JSON.parse(up.text); } catch {}
    const image = new Image();
    image.src = base + '/' + file.id + '?inline=true';
    const shown = await image.decode().then(() => image.naturalWidth === 2, () => false);
    const part = await fetch(base + '/' + file.id, { headers: { Range: 'bytes=0-3' } });
    const partly = part.status === 206 && (await part.arrayBuffer()).byteLength === 4 &&
      (part.headers.get('content-range') ?? '').startsWith('bytes 0-3/');
    const link = document.createElement('a');
    link.href = base + '/' + file.id;
    link.download = 'dot.png';
    document.body.append(link);
    link.click();
    link.remove();
    window.open(base + '/' + file.id + '?inline=true', '_blank');
    return {
      uploaded: up.status === 201 && file.size === png.size && file.streamed === true,
      upload: up.status + ' ' + up.text.slice(0, 100),
      size: png.size,
      shown,
      partly,
    };
  })()`)) as {
    uploaded: boolean;
    upload: string;
    size: number;
    shown: boolean;
    partly: boolean;
  };
  for (let waited = 0; waited < 10_000; waited += 100) {
    if (fixture.downloaded().length > 0 && fixture.fileWindows() > 0) break;
    await sleep(100);
  }
  const [saved] = fixture.downloaded();
  const downloaded =
    saved !== undefined && basename(saved) === 'dot.png' && statSync(saved).size === page.size;
  const windows = fixture.fileWindows();
  return {
    ...page,
    downloaded,
    windows,
    passed: page.uploaded && page.shown && page.partly && downloaded && windows === 1,
  };
}

/** On request: the stand-in offers a newer version, the program says so once, and opens the page
 * of that version, built from the version and not from the address in the answer. */
async function updateCheck(window: BrowserWindow, fixture: SmokeFixture) {
  const before = fixture.opened().length;
  const state = (await window.webContents.executeJavaScript(`(async () => {
    window.desktop.checkUpdates();
    const deadline = Date.now() + 10000;
    for (;;) {
      const { updates } = await window.desktop.state();
      if (updates.status === 'available' || updates.status === 'failed' || Date.now() > deadline) {
        window.desktop.openUpdate();
        return updates;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  })()`)) as { status: string; version: string | null };
  await sleep(300);
  const opened = fixture.opened().slice(before);
  return {
    status: state.status,
    version: state.version,
    announced: fixture.announced().join(','),
    opened: opened.join(','),
    passed:
      state.status === 'available' &&
      state.version === offeredVersion &&
      fixture.announced().join(',') === offeredVersion &&
      opened.length === 1 &&
      opened[0] === releasePage(offeredVersion),
  };
}

/** A call for the meeting window; the window is chosen by it, not by the link. */
const smokeCall = '00000000-0000-4000-8000-000000000001';

interface MeetingParts {
  openMeeting: (link: string, call: string | null) => void;
  meetingWindow: MeetingWindow;
  picker: ScreenPicker;
}

async function until<T>(what: string, test: () => T | null | undefined | false, ms = 10_000) {
  for (let waited = 0; waited < ms; waited += 50) {
    const found = test();
    if (found) return found;
    await sleep(50);
  }
  throw new Error(`waited in vain: ${what}`);
}

/** The meeting in a window of the program, with a stand-in for its page: nothing of the program is
 * in reach, only the origin of the meeting shows, and a screen is shared only when the person
 * chooses one. */
async function meetingCheck(
  page: string,
  main: BrowserWindow,
  fixture: SmokeFixture,
  { openMeeting, meetingWindow, picker }: MeetingParts,
) {
  const before = fixture.opened().length;
  await main.webContents.executeJavaScript('window.desktop.setPreferences({ meetingsHere: true })');
  openMeeting(page, smokeCall);
  const window = await until('the window of the meeting', () => meetingWindow.window);
  const contents = window.webContents;
  if (contents.isLoading()) {
    await new Promise<void>((done) => contents.once('did-finish-load', () => done()));
  }
  const run = (code: string) => contents.executeJavaScript(code, true) as Promise<unknown>;
  const reach = await run(
    '[typeof window.desktop, typeof window.picker, typeof process, typeof require].join()',
  );
  const permissions =
    await run(`Promise.all(['camera', 'microphone', 'geolocation', 'notifications']
    .map((name) => navigator.permissions.query({ name }).then(({ state }) => state)))
    .then((states) => states.join())`);
  const floating = await run('typeof documentPictureInPicture');
  // The same call again, with a new link: the window stays.
  openMeeting(`${page}?launch=again`, smokeCall);
  const same = meetingWindow.window === window;

  // Sharing: refused when the person cancels, otherwise the chosen source.
  const share = () =>
    run(`navigator.mediaDevices.getDisplayMedia({ video: true }).then(
      (stream) => { const kind = stream.getVideoTracks()[0]?.kind; stream.getTracks().forEach((track) => track.stop()); return kind; },
      (error) => error.name)`);
  const choose = async (code: string) => {
    const asked = share();
    const asking = await until('the question', () => picker.window);
    await until('its page', () => asking.isVisible());
    const choices = (await asking.webContents.executeJavaScript(`(async () => {
      const buttons = () => [...document.querySelectorAll('button')];
      for (let i = 0; i < 100 && !document.querySelector('.picker-list')?.children.length; i++)
        await new Promise((resolve) => setTimeout(resolve, 50));
      const choices = document.querySelectorAll('.picker li button');
      const count = choices.length;
      const chosen = ${code};
      setTimeout(() => chosen.click(), 50);
      return count;
    })()`)) as number;
    return { answer: await asked, choices };
  };
  const cancelled = await choose('buttons().find((button) => button.textContent === "Cancel")');
  // A machine without anything to share: only the refusal is checked.
  const shared = cancelled.choices > 0 ? await choose('choices[0]') : null;

  await run('void window.open("https://example.com/")');
  await run('void (location.href = "https://example.org/")');
  await sleep(500);
  const stayed = contents.getURL() === page;
  const opened = fixture.opened().slice(before).join();
  await run('window.close()').catch(() => undefined);
  await until('the end of the window', () => meetingWindow.window === null);
  const result = { reach, permissions, floating, same, cancelled, shared, stayed, opened };
  return {
    ...result,
    passed:
      reach === 'undefined,undefined,undefined,undefined' &&
      permissions === 'granted,granted,denied,denied' &&
      floating === 'undefined' &&
      same &&
      cancelled.answer === 'NotAllowedError' &&
      (shared === null || shared.answer === 'video') &&
      stayed &&
      opened === 'https://example.com/' &&
      !main.isDestroyed(),
  };
}
