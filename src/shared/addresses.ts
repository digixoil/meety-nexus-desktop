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

/** Reads what a person types or pastes: an address of Nexus, or an invitation link
 * (`https://nexus.example.com/#code=XXXX-XXXX-XXXX`). Returns `null` for anything else. */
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
    const match = /^#code=(.*)$/.exec(url.hash);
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
