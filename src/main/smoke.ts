import type { BrowserWindow } from 'electron';

/** A short check of the running program for the gates. First: the window has started, has no Node
 * and only its bridge, keeps its page policy, reaches the gateway and nothing else. Then, against a
 * stand-in for Nexus (`scripts/fake-nexus.mjs`): choose the server, sign in with a code, call, and
 * the meeting goes to the browser of the system. Only in an unpacked build started with
 * `NEXUS_DESKTOP_SMOKE=1` and a profile folder of its own (`NEXUS_DESKTOP_PROFILE`). */

export function smokeProfile(packaged: boolean) {
  const folder = process.env.NEXUS_DESKTOP_PROFILE;
  return !packaged && process.env.NEXUS_DESKTOP_SMOKE === '1' && folder ? folder : null;
}

/** The stand-in server, its code and the link of its meeting, if the smoke has one. */
export function smokeServer() {
  const server = process.env.NEXUS_DESKTOP_SMOKE_SERVER;
  const code = process.env.NEXUS_DESKTOP_SMOKE_CODE;
  const link = process.env.NEXUS_DESKTOP_SMOKE_LINK;
  return server && code && link ? { server, code, link } : null;
}

const helpers = `
  const until = async (what, test, ms = 15000) => {
    const deadline = Date.now() + ms;
    for (;;) {
      const found = test();
      if (found) return found;
      if (Date.now() > deadline) throw new Error('waited in vain: ' + what);
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  };
  const field = (name) =>
    [...document.querySelectorAll('label')]
      .find((label) => label.textContent.trim().startsWith(name))?.control;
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

const flow = (server: string, code: string) => `(async () => {
  ${helpers}
  const violations = () => Number(document.body.dataset.policyViolations ?? '0');
  const before = violations();
  const address = await until('server form', () => field('Address'));
  fill(address, ${JSON.stringify(server)});
  address.form.requestSubmit();
  const codeField = await until('sign-in form', () => field('Code'));
  fill(codeField, ${JSON.stringify(code)});
  codeField.form.requestSubmit();
  const call = await until('a contact to call', () => {
    const button = document.querySelector('[aria-label="Audio call to Bea Smoke"]');
    return button && !button.disabled ? button : null;
  });
  call.click();
  await until('the meeting link', () =>
    [...document.querySelectorAll('a')].find((a) => a.textContent.includes('Open meeting')));
  return { violations: violations() - before };
})()`;

export interface SmokeFixture {
  server: string;
  code: string;
  link: string;
  /** What the program has handed to the browser of the system. */
  opened: () => readonly string[];
}

export async function runSmoke(window: BrowserWindow, fixture: SmokeFixture | null) {
  const result = (await window.webContents.executeJavaScript(basics)) as Record<string, unknown>;
  let passed =
    result.ready === true &&
    result.node === 'undefined undefined' &&
    result.bridge === 'cancelMeeting,expectMeeting,forgetServer,onWake,selectServer,state' &&
    result.violations === 0 &&
    result.api === 400 &&
    result.outside === 'blocked';
  if (passed && fixture) {
    try {
      const steps = (await window.webContents.executeJavaScript(
        flow(fixture.server, fixture.code),
      )) as { violations: number };
      // The meeting has opened by itself after the call, once, and nothing else has.
      const opened = fixture.opened();
      result.flow = { ...steps, opened: opened.length, rightLink: opened[0] === fixture.link };
      passed = steps.violations === 0 && opened.length === 1 && opened[0] === fixture.link;
    } catch (error) {
      result.flow = String(error);
      passed = false;
    }
  }
  console.log(`smoke ${passed ? 'passed' : 'FAILED'} ${JSON.stringify(result)}`);
  return passed ? 0 : 1;
}
