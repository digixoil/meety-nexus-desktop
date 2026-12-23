// A small stand-in for a Nexus server, for the smoke: the routes of the Client API that signing in,
// one call and files of a conversation need, with answers in the shape of the published
// description. Loopback only.
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';

export const smokeCode = 'SMOK-E123-4567';
export const serverVersion = '9.8.7-smoke';
export const meetingLink = 'https://meet.example.test/r/smoke-room';
const token = `smoke-${randomUUID()}`;
const me = { id: randomUUID(), loginName: 'ada', displayName: 'Ada Smoke' };
const other = { id: randomUUID(), loginName: 'bea', displayName: 'Bea Smoke' };
export const smokeContact = `${other.loginName}:${other.displayName}`;
const device = { id: randomUUID(), name: 'Desktop' };

/** `answers` adds or replaces answers for a signed-in device, by route: an object, or the bytes of a PNG. */
export function startFakeNexus({ person = me, version = serverVersion, answers = {} } = {}) {
  let revision = 1;
  let current = null;
  const streams = new Set();
  const seen = [];
  const files = new Map();

  const send = (response, status, body, type = 'application/json') => {
    response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    response.end(body === undefined ? undefined : JSON.stringify(body));
  };
  const problem = (response, status, name) =>
    send(
      response,
      status,
      { type: `urn:meety-nexus:${name}`, title: name, status },
      'application/problem+json',
    );
  const situation = () => ({ revision, settingsVersion: 1, current });

  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost');
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const route = `${request.method} ${path}`;
    seen.push(route);
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      const bytes = Buffer.concat(chunks);
      const body = bytes.toString();
      // A stand-in for the release feed on GitHub; the address in it must not be followed.
      if (route === 'GET /releases/latest') {
        return send(response, 200, {
          tag_name: 'v99.0.0',
          draft: false,
          prerelease: false,
          html_url: 'https://example.invalid/not-the-release-page',
        });
      }
      // A stand-in for the page of a meeting.
      if (route === 'GET /meeting') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return response.end('<!doctype html><title>Meeting</title><p>In the meeting');
      }
      // The discovery document of a 0.5 server, as Nexus writes it.
      if (route === 'GET /.well-known/meety-nexus') {
        return send(response, 200, {
          format: 1,
          product: 'meety-nexus',
          server: { version, commit: '0' },
          apis: { client: { base: '/api/v1', contract: '0.5', oldest: '0.5' } },
          clients: {
            web: { url: 'http://127.0.0.1/' },
            desktop: { minimum: '0.2.0', downloads: [] },
          },
          links: {},
        });
      }
      if (route === 'GET /version') {
        return send(response, 200, { product: 'Meety Nexus', version, commit: '0' });
      }
      if (route === 'POST /devices') {
        const { code } = JSON.parse(body || '{}');
        return code === smokeCode
          ? send(response, 201, { token, user: person, device })
          : problem(response, 400, 'invalid-code');
      }
      if (request.headers.authorization !== `Bearer ${token}`) {
        return problem(response, 401, 'sign-in-required');
      }
      const answer = answers[route];
      if (Buffer.isBuffer(answer)) {
        response.writeHead(200, { 'Content-Type': 'image/png' });
        return response.end(answer);
      }
      if (answer) return send(response, 200, answer);
      switch (route) {
        case 'GET /me':
          return send(response, 200, { user: person, device });
        case 'GET /settings':
          return send(response, 200, { version: 1, settings: {} });
        case 'GET /calls/current':
          return send(response, 200, situation());
        case 'GET /directory':
          return send(response, 200, { users: [{ ...other, canCall: true }] });
        case 'GET /devices':
          return send(response, 200, { devices: [] });
        case 'GET /calls':
          return send(response, 200, { revision, calls: [], more: false, newMissed: 0 });
        case 'GET /users':
          return send(response, 200, {
            users: url.searchParams.get('search') === other.loginName ? [other] : [],
          });
        case 'POST /calls': {
          const order = JSON.parse(body || '{}');
          current = {
            id: randomUUID(),
            version: 1,
            type: order.type,
            role: 'caller',
            state: 'ready',
            otherUser: { id: other.id, displayName: other.displayName },
            secondsLeft: null,
            onThisDevice: true,
            failure: null,
            endReason: null,
          };
          revision++;
          for (const stream of streams)
            stream.write(`event: call\ndata: {"revision":${revision}}\n\n`);
          return send(response, 200, { ...situation(), call: current });
        }
        case 'GET /events': {
          response.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-store',
          });
          response.write('event: sync\ndata: {}\n\n');
          const beat = setInterval(() => response.write('event: heartbeat\ndata: {}\n\n'), 2000);
          streams.add(response);
          request.on('close', () => {
            clearInterval(beat);
            streams.delete(response);
          });
          return;
        }
      }
      const upload = /^\/conversations\/[\w-]{36}\/attachments$/.test(path);
      if (request.method === 'POST' && upload) {
        const file = {
          id: randomUUID(),
          name: url.searchParams.get('name') ?? 'file',
          contentType: request.headers['content-type'] ?? 'application/octet-stream',
          size: bytes.length,
          width: null,
          height: null,
          available: true,
          inline: true,
        };
        files.set(file.id, { ...file, bytes });
        // Not of Nexus: tells the smoke that the file came as it was read, not whole.
        return send(response, 201, {
          ...file,
          streamed: request.headers['transfer-encoding'] === 'chunked',
        });
      }
      const download = path.match(/^\/conversations\/[\w-]{36}\/attachments\/([\w-]{36})$/);
      const file = request.method === 'GET' && download ? files.get(download[1]) : undefined;
      if (file) {
        const inline = url.searchParams.get('inline') === 'true';
        const headers = {
          'Content-Type': file.contentType,
          'Accept-Ranges': 'bytes',
          'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        };
        const asked = /^bytes=(\d+)-(\d+)$/.exec(request.headers.range ?? '');
        if (asked) {
          const [from, to] = [Number(asked[1]), Math.min(Number(asked[2]), file.size - 1)];
          response.writeHead(206, {
            ...headers,
            'Content-Range': `bytes ${from}-${to}/${file.size}`,
            'Content-Length': to - from + 1,
          });
          return response.end(file.bytes.subarray(from, to + 1));
        }
        response.writeHead(200, { ...headers, 'Content-Length': file.size });
        return response.end(file.bytes);
      }
      if (request.method === 'POST' && current && path === `/calls/${current.id}/join`) {
        return send(response, 200, { url: meetingLink });
      }
      return problem(response, 404, 'not-found');
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        origin: `http://127.0.0.1:${port}`,
        seen,
        close: () => {
          for (const stream of streams) stream.destroy();
          server.close();
        },
      });
    });
  });
}
