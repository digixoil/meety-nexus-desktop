/** The address of a Nexus server, and the invitation links that carry one with a code. Used by the
 * main process, which decides, and by the window, which only shows. */

/** Loopback addresses may use HTTP: a server on the own machine, for development. */
const loopback = new Set(['localhost', '127.0.0.1', '[::1]']);

const longestAddress = 2048;
const codePattern = /^[A-Za-z0-9-]{4,64}$/;

export interface ServerAddress {
  /** `https://host[:port]`, without path, query or fragment. */
  origin: string;
  /** The one-time code of an invitation, if the text was one. */
  code: string | null;
}

/** Reads what a person types or pastes: an address of Nexus, or a link with a code
 * (`https://nexus.example.com/#code=XXXX-XXXX-XXXX`), also an invitation to create an account
 * (`#invite=`): the window finds out which it is. Returns `null` for anything else. */
export function readServerAddress(text: string): ServerAddress | null {
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > longestAddress) {
    return null;
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    return null;
  }
  const secure = url.protocol === 'https:';
  const local = url.protocol === 'http:' && loopback.has(url.hostname);
  if (!(secure || local) || url.username || url.password || url.search) {
    return null;
  }
  if (url.pathname !== '/' && url.pathname !== '') {
    return null;
  }
  let code: string | null = null;
  if (url.hash) {
    const match = /^#(?:code|invite)=(.*)$/.exec(url.hash);
    if (!match?.[1] || !codePattern.test(match[1])) {
      return null;
    }
    code = match[1];
  }
  return { origin: url.origin, code };
}

/** The origin of a saved or selected server, checked again. */
export function isServerOrigin(value: unknown): value is string {
  return typeof value === 'string' && readServerAddress(value)?.origin === value;
}

/** The scheme of the program's own links: `meety-nexus-desktop://join?url=<invitation>`, where
 * `<invitation>` is a Nexus invitation link, percent-encoded as a whole. */
export const invitationScheme = 'meety-nexus-desktop';

/** An invitation in a link of the program's scheme, as the text a person could have pasted
 * (`https://host/#code=XXXX`), or `null`. Opening it fills the form; it never signs in by itself. */
export function readInvitationLink(text: unknown): string | null {
  if (typeof text !== 'string' || text.length > longestAddress * 2) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (
    url.protocol !== `${invitationScheme}:` ||
    url.hostname !== 'join' ||
    url.username ||
    url.password ||
    url.port ||
    (url.pathname !== '' && url.pathname !== '/') ||
    url.hash
  ) {
    return null;
  }
  const keys = [...url.searchParams.keys()];
  const invitation = url.searchParams.get('url');
  if (keys.length !== 1 || invitation === null) {
    return null;
  }
  const address = readServerAddress(invitation);
  return address?.code ? `${address.origin}/#code=${address.code}` : null;
}
