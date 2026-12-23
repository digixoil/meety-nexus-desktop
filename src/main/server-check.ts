import { fit, type Discovery } from '@meety-labs/nexus-client/core';
import type { ServerFit } from '../shared/bridge.js';

/** Where the official releases of this program are listed. */
export const officialReleases = 'https://github.com/russlank/meety-nexus-desktop/releases';

/** What the selected server says about this program, from its discovery document. `absent`: a server
 * from before the document (0.4 and older). A development build counts as the version it leads to. */
export function judge(answer: Discovery | 'absent', installed: string): ServerFit {
  if (answer === 'absent') {
    return { verdict: 'older', version: null, releases: null };
  }
  const own = installed.replace(/[-+].*$/u, '');
  const { verdict, serverOlder, release } = fit(answer, 'desktop', own);
  const releases = release?.releases && isHttps(release.releases) ? release.releases : null;
  if (verdict === 'update') {
    return { verdict, version: release?.minimum ?? null, releases };
  }
  if (verdict === 'notice') {
    return { verdict, version: release?.recommended ?? null, releases };
  }
  return { verdict: serverOlder ? 'older' : 'fits', version: null, releases: null };
}

/** The page to open for an update that the server asks for: its own page, else the official one. */
export function updatePage(server: ServerFit): string {
  return server.releases ?? officialReleases;
}

/** The host that the person sees before the page opens. */
export function hostOf(address: string): string {
  return new URL(address).host;
}

/** What `selectServer` answers for a server that this version does not work with, or `null`. */
export function refusal(server: ServerFit): string | null {
  if (server.verdict !== 'update') return null;
  const needed = server.version
    ? `Meety Nexus Desktop ${server.version} or newer`
    : 'a newer Meety Nexus Desktop';
  return `This server needs ${needed}. Get it from ${hostOf(updatePage(server))}.`;
}

function isHttps(address: string): boolean {
  try {
    const url = new URL(address);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}
