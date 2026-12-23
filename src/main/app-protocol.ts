import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { isAppAddress } from '../shared/bridge.js';
import { fileAddress } from './attachments.js';
import type { Gateway } from './gateway.js';

/** The same policy as the page of a Nexus server, with `connect-src` to the own origin only: the
 * window reaches the server through the gateway. Pictures, sound and video of conversations come
 * through it too. */
export const pagePolicy =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self'; font-src 'self'; " +
  "connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

/** Answers requests of the window: its files from `directory`, and the Client API, the version and the
 * discovery document of the server through the gateway. Nothing outside `directory`, no other host, no other scheme. */
export function serveApp(directory: string, gateway: Gateway) {
  const root = resolve(directory);
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    if (!isAppAddress(request.url)) {
      return new Response(null, { status: 404 });
    }
    if (url.pathname.startsWith('/api/v1/')) {
      // The API is for scripts of the page, never a page itself; only a file of a conversation is
      // downloaded, or shown in a window of its own (file-window.ts).
      if (request.headers.get('sec-fetch-mode') === 'navigate' && !fileAddress(request.url)) {
        return new Response(null, { status: 403 });
      }
      return gateway.handle(request);
    }
    if (url.pathname === '/.well-known/meety-nexus' && request.method === 'GET') {
      // The discovery document of the selected server, checked, for the client's `discovery()`.
      const document = await gateway.discovery();
      return document === null
        ? new Response(null, { status: 502 })
        : document === 'absent'
          ? new Response(null, { status: 404 })
          : Response.json(document, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (url.pathname === '/version' && request.method === 'GET') {
      // The client asks its own address for the version of the server.
      const version = await gateway.serverVersion();
      return version === null
        ? new Response(null, { status: 502 })
        : Response.json({ version }, { headers: { 'Cache-Control': 'no-store' } });
    }
    if (request.method !== 'GET') {
      return new Response(null, { status: 405 });
    }
    let path: string;
    try {
      path = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname);
    } catch {
      return new Response(null, { status: 404 });
    }
    const file = resolve(root, `.${path}`);
    const type = types[extname(file)];
    if (!file.startsWith(root + sep) || !type) {
      return new Response(null, { status: 404 });
    }
    try {
      return new Response(await readFile(file), {
        headers: {
          'Content-Type': type,
          'Content-Security-Policy': pagePolicy,
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        },
      });
    } catch {
      return new Response(null, { status: 404 });
    }
  };
}
