import type { BrowserWindow } from 'electron';
import { isMeetingLink } from './meetings.js';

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
  // An invitation fills both forms; nothing goes on until the person does.
  const filled = !invited || await until('the invitation',
    () => address.value === ${JSON.stringify(`${server}/#code=${code}`)}, 5000).catch(() => false);
  // First a wrong address, where nothing answers: the way back to choosing must be there.
  const typed = address.value;
  fill(address, 'http://127.0.0.1:9');
  address.form.requestSubmit();
  const other = await until('the way back', () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent === 'Other server'));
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
  // Into the tray: the main process closes the window next.
  const tray = (await window.desktop.setPreferences({ closeToTray: true })).closeToTray;
  return { violations: violations() - before, clean, tray, invitation: Boolean(filled && offered) };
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
      'cancelMeeting,diagnostics,expectMeeting,forgetServer,onInvitation,onWake,selectServer,setPreferences,showWindow,state' &&
    result.violations === 0 &&
    result.api === 400 &&
    result.outside === 'blocked';
  if (passed && fixture) {
    try {
      const steps = (await window.webContents.executeJavaScript(flow(fixture))) as {
        violations: number;
        clean: boolean;
        tray: boolean;
        invitation: boolean;
      };
      // The meeting has opened by itself after the call, once, and nothing else has.
      const opened = fixture.opened();
      // Closed with the tray chosen: hidden, not gone; "Show" brings it back.
      window.close();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const hidden = !window.isDestroyed() && !window.isVisible();
      show();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const shown = !window.isDestroyed() && window.isVisible();
      const right = fixture.link ? opened[0] === fixture.link : isMeetingLink(opened[0]);
      result.flow = { ...steps, opened: opened.length, rightLink: right, hidden, shown };
      passed =
        steps.violations === 0 &&
        steps.clean &&
        steps.tray &&
        steps.invitation &&
        hidden &&
        shown &&
        opened.length === 1 &&
        right;
    } catch (error) {
      result.flow = String(error);
      passed = false;
    }
  }
  console.log(`smoke ${passed ? 'passed' : 'FAILED'} ${JSON.stringify(result)}`);
  return passed ? 0 : 1;
}
