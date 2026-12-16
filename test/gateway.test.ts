import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defaultLimits, Gateway, type GatewayLimits } from '../src/main/gateway.js';
import { Profile, type Vault } from '../src/main/profile.js';

const server = 'https://nexus.example.com';
const token = 't'.repeat(40);
const id = '0b6c2b8e-55a4-4c1e-9c43-7f1a2b3c4d5e';
const app = 'nexus-app://app/api/v1';

const vault: Vault = {
  available: async () => true,
  encrypt: async (text) => Buffer.from(text),
  decrypt: async (data) => ({ text: data.toString(), again: false }),
};

interface Sent {
  url: string;
  init: RequestInit;
}

let folder: string;
let profile: Profile;
let sent: Sent[];
let answer: (sent: Sent) => Promise<Response> | Response;

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });

const fetcher = (async (url: string, init: RequestInit) => {
  const one = { url, init };
  sent.push(one);
  return answer(one);
}) as typeof fetch;

const gateway = (limits: Partial<GatewayLimits> = {}) =>
  new Gateway(profile, fetcher, { ...defaultLimits, ...limits });

/** The one request that went out. */
function only(): Sent {
  expect(sent).toHaveLength(1);
  return sent[0] as Sent;
}

const header = (one: Sent, name: string) => (one.init.headers as Record<string, string>)[name];

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'nexus-desktop-gateway-'));
  profile = new Profile(join(folder, 'profile.json'), vault);
  await profile.load();
  await profile.selectServer(server);
  sent = [];
  answer = () => json({ ok: true });
});

afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

describe('the gateway', () => {
  it('signs in: the token stays in the main process', async () => {
    answer = () => json({ token, device: { id } }, 201);
    const response = await gateway().handle(
      new Request(`${app}/devices`, { method: 'POST', body: '{"code":"ABCD-EFGH"}' }),
    );
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ device: { id } });
    expect(profile.token).toBe(token);
    expect(only().url).toBe(`${server}/api/v1/devices`);
    expect(header(only(), 'Authorization')).toBeUndefined();
  });

  it('adds the token, never follows a redirect, sends no cookies', async () => {
    await profile.signedIn(token);
    const response = await gateway().handle(new Request(`${app}/calls/${id}`));
    expect(response.status).toBe(200);
    expect(header(only(), 'Authorization')).toBe(`Bearer ${token}`);
    expect(only().init.redirect).toBe('error');
    expect(only().init.credentials).toBe('omit');
  });

  it.each([
    ['GET', '/admin'],
    ['GET', '/calls/not-an-id'],
    ['GET', '/meetings/x/join'],
    ['POST', '/me'],
    ['DELETE', '/settings'],
    ['GET', '/me/../admin'],
  ])('only routes of the client: %s %s is not found', async (method, path) => {
    await profile.signedIn(token);
    const response = await gateway().handle(new Request(`${app}${path}`, { method }));
    expect(response.status).toBe(404);
    expect(sent).toEqual([]);
  });

  it('without a sign-in only signing in goes out', async () => {
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(401);
    await profile.signedIn(token);
    const again = await gateway().handle(
      new Request(`${app}/devices`, { method: 'POST', body: '{}' }),
    );
    expect(again.status).toBe(409);
    expect(sent).toEqual([]);
  });

  it('without a server nothing goes out', async () => {
    await profile.forgetAll();
    expect((await gateway().handle(new Request(`${app}/me`))).status).toBe(400);
  });

  it('refuses a request that is too large', async () => {
    await profile.signedIn(token);
    const response = await gateway({ request: 8 }).handle(
      new Request(`${app}/settings`, { method: 'PATCH', body: '{"a":"0123456789"}' }),
    );
    expect(response.status).toBe(413);
    expect(sent).toEqual([]);
  });

  it('refuses an answer that is too large', async () => {
    await profile.signedIn(token);
    answer = () => json({ text: 'x'.repeat(100) });
    const response = await gateway({ answer: 50 }).handle(new Request(`${app}/me`));
    expect(response.status).toBe(502);
    expect((await response.json()).type).toBe('urn:meety-nexus:answer-too-large');
  });

  it('limits requests at the same time', async () => {
    await profile.signedIn(token);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    answer = async () => {
      await held;
      return json({});
    };
    const limited = gateway({ requests: 1 });
    const first = limited.handle(new Request(`${app}/me`));
    const second = await limited.handle(new Request(`${app}/me`));
    expect(second.status).toBe(429);
    release();
    expect((await first).status).toBe(200);
    expect((await limited.handle(new Request(`${app}/me`))).status).toBe(200);
  });

  it('a server that does not answer in time', async () => {
    await profile.signedIn(token);
    answer = ({ init }) =>
      new Promise((_, reject) =>
        init.signal?.addEventListener('abort', () => reject(new Error('aborted'))),
      );
    const response = await gateway({ timeout: 20 }).handle(new Request(`${app}/me`));
    expect(response.status).toBe(502);
    expect((await response.json()).type).toBe('urn:meety-nexus:unreachable');
  });

  it('forgets the token when the server no longer knows the device', async () => {
    await profile.signedIn(token);
    answer = () => json({ type: 'urn:meety-nexus:sign-in-required' }, 401);
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(401);
    expect(profile.token).toBeNull();
    expect(profile.server).toBe(server);
  });

  it('keeps the token when a proxy answers 401', async () => {
    await profile.signedIn(token);
    answer = () =>
      new Response('<html>login</html>', { status: 401, headers: { 'Content-Type': 'text/html' } });
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(502);
    expect((await response.json()).type).toBe('urn:meety-nexus:not-nexus');
    expect(profile.token).toBe(token);
  });

  it('signing out forgets the token', async () => {
    await profile.signedIn(token);
    answer = () => new Response(null, { status: 204 });
    const response = await gateway().handle(
      new Request(`${app}/devices/current`, { method: 'DELETE' }),
    );
    expect(response.status).toBe(204);
    expect(profile.token).toBeNull();
  });

  it('passes on a sensible Retry-After only', async () => {
    await profile.signedIn(token);
    answer = () => json({ type: 'urn:meety-nexus:too-many-requests' }, 429, { 'Retry-After': '7' });
    expect((await gateway().handle(new Request(`${app}/me`))).headers.get('retry-after')).toBe('7');
    answer = () =>
      json({ type: 'urn:meety-nexus:too-many-requests' }, 429, { 'Retry-After': 'soon' });
    expect(
      (await gateway().handle(new Request(`${app}/me`))).headers.get('retry-after'),
    ).toBeNull();
  });

  it('a request of an earlier sign-in gets no answer', async () => {
    await profile.signedIn(token);
    answer = async () => {
      await profile.forgetToken();
      return json({ user: 'old' });
    };
    const response = await gateway().handle(new Request(`${app}/me`));
    expect(response.status).toBe(503);
  });

  it('tells the meetings the link that the server gave for joining', async () => {
    await profile.signedIn(token);
    const learned: unknown[] = [];
    const joining = new Gateway(profile, fetcher, defaultLimits, {
      learned: (link, lifetime) => learned.push([link, lifetime.aborted]),
    });
    answer = () => json({ url: 'https://meet.example.com/r/abc' });
    const response = await joining.handle(
      new Request(`${app}/calls/${id}/join`, { method: 'POST' }),
    );
    expect(await response.json()).toEqual({ url: 'https://meet.example.com/r/abc' });
    expect(learned).toEqual([['https://meet.example.com/r/abc', false]]);
    answer = () => json({ type: 'urn:meety-nexus:call-not-ready' }, 409);
    await joining.handle(new Request(`${app}/calls/${id}/join`, { method: 'POST' }));
    expect(learned).toHaveLength(1);
  });

  it('relays a stream until the sign-in ends, and counts streams', async () => {
    await profile.signedIn(token);
    let push!: ReadableStreamDefaultController<Uint8Array>;
    answer = () =>
      new Response(
        new ReadableStream<Uint8Array>({ start: (controller) => void (push = controller) }),
        {
          headers: { 'Content-Type': 'text/event-stream' },
        },
      );
    const limited = gateway({ streams: 1, timeout: 20 });
    const response = await limited.handle(new Request(`${app}/events`));
    expect(response.headers.get('content-type')).toBe('text/event-stream');
    expect((await limited.handle(new Request(`${app}/events`))).status).toBe(429);

    if (!response.body) throw new Error('no stream');
    const reader = response.body.getReader();
    push.enqueue(new TextEncoder().encode('event: sync\n\n'));
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('event: sync\n\n');
    // The timeout applies until the stream begins, not to the stream itself.
    await new Promise((resolve) => setTimeout(resolve, 40));
    push.enqueue(new TextEncoder().encode('data: x\n\n'));
    expect((await reader.read()).done).toBe(false);

    await profile.forgetToken();
    await expect(reader.read()).rejects.toThrow();
    await profile.signedIn(token);
    expect((await limited.handle(new Request(`${app}/events`))).status).toBe(200);
  });

  it('an ended stream leaves no listener on the sign-in', async () => {
    await profile.signedIn(token);
    const added = vi.spyOn(profile.lifetime, 'addEventListener');
    const removed = vi.spyOn(profile.lifetime, 'removeEventListener');
    answer = () =>
      new Response('data: x\n\n', { headers: { 'Content-Type': 'text/event-stream' } });
    const relaying = gateway();
    for (let round = 0; round < 20; round++) {
      await (await relaying.handle(new Request(`${app}/events`))).text();
      await (await relaying.handle(new Request(`${app}/events`))).body?.cancel();
    }
    expect(relaying.openStreams).toBe(0);
    expect(added).toHaveBeenCalledTimes(40);
    expect(removed.mock.calls.map(([, listener]) => listener)).toEqual(
      added.mock.calls.map(([, listener]) => listener),
    );
  });

  it('asks for the version of the server without the token', async () => {
    await profile.signedIn(token);
    answer = () => json({ product: 'Meety Nexus', version: '0.4.2', commit: 'a21c45eacb' });
    expect(await gateway().serverVersion()).toBe('0.4.2');
    expect(only().url).toBe(`${server}/version`);
    expect(header(only(), 'Authorization')).toBeUndefined();
    expect(only().init.redirect).toBe('error');
  });

  it.each([
    ['an error', () => json({ version: '0.4.2' }, 500)],
    ['no version', () => json({})],
    ['other text', () => json({ version: 'see https://example.com' })],
    ['a page', () => new Response('<html>')],
    ['a long answer', () => json({ version: '0.4.2', more: 'x'.repeat(5000) })],
    ['nothing', () => Promise.reject(new Error('offline'))],
  ])('no version from %s', async (_, given) => {
    answer = given;
    expect(await gateway().serverVersion()).toBeNull();
  });
});
