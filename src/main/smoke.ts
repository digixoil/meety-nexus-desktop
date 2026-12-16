import { readFileSync } from 'node:fs';
import type { BrowserWindow } from 'electron';
import { channels } from '../shared/bridge.js';
import { isMeetingLink } from './meetings.js';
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
}

export async function runSmoke(
  window: BrowserWindow,
  fixture: SmokeFixture | null,
  { show }: { show: () => void },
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
      const update = smokeUpdates() ? await updateCheck(window, fixture) : null;
      result.update = update;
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
        (update === null || update.passed);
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
