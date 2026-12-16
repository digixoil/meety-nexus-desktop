// A small stand-in for a Nexus server, for the smoke: the routes of the Client API that signing in
// and one call need, with answers in the shape of the published description. Loopback only.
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
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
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
