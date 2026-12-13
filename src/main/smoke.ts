import type { BrowserWindow } from 'electron';

/** A short check of the running program for the gates: the window has started, has no Node and
 * only its bridge, keeps its page policy, reaches the gateway and nothing else. Only in an unpacked build started with
 * `NEXUS_DESKTOP_SMOKE=1` and a profile folder of its own (`NEXUS_DESKTOP_PROFILE`). */

export function smokeProfile(packaged: boolean) {
  const folder = process.env.NEXUS_DESKTOP_PROFILE;
  return !packaged && process.env.NEXUS_DESKTOP_SMOKE === '1' && folder ? folder : null;
}

const inPage = `(async () => {
  const deadline = Date.now() + 15000;
  while (!document.body.dataset.desktopReady && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const api = await fetch('/api/v1/me').then((answer) => answer.status, () => 0);
  let outside = 'blocked';
  try { await fetch('https://example.invalid/'); outside = 'reached'; } catch {}
  return {
    ready: document.body.dataset.desktopReady === 'yes',
    title: document.title,
    node: typeof require + ' ' + typeof process,
    bridge: Object.keys(window.desktop ?? {}).sort().join(','),
    violations: Number(document.body.dataset.policyViolations ?? '0'),
    api,
    outside,
  };
})()`;

export async function runSmoke(window: BrowserWindow): Promise<number> {
  const result = (await window.webContents.executeJavaScript(inPage)) as Record<string, unknown>;
  const passed =
    result.ready === true &&
    result.node === 'undefined undefined' &&
    result.bridge === 'forgetServer,onWake,selectServer,state' &&
    result.violations === 0 &&
    result.api === 400 &&
    result.outside === 'blocked';
  console.log(`smoke ${passed ? 'passed' : 'FAILED'} ${JSON.stringify(result)}`);
  return passed ? 0 : 1;
}
